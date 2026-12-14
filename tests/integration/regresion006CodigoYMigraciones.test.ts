import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { User } from '../../server/models/sql/User.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { Ticket } from '../../server/models/sql/Ticket.model.js';
import { Sequelize } from 'sequelize';
import { crearUsuario, crearTrabajo } from '../helpers/fixtures.js';
import { codigoDelTrabajo } from '../../shared/chat/avisosDelContrato.js';
import mensajes from '../../migrations/20261213100000-autor-y-fecha-de-mensajes-ticket.cjs';
import categorias from '../../migrations/20261213110000-categorias-de-tickets-qa006.cjs';

jest.mock('../../server/index.js', () => ({ __esModule: true, socketService: new Proxy({}, {get:()=>()=>undefined}) }));
describe('QA006 búsqueda y migraciones reversibles (base de pruebas aislada)', () => {
  let owner: any, job: any;
  const app = express();
  const ids: string[] = [];
  beforeAll(async () => {
    owner=await crearUsuario({role:'admin',adminRole:'owner'});
    job=await crearTrabajo(owner.id,{status:'suspended',pricingMode:'quote',price:0});
    app.use('/api/admin/search',(await import('../../server/routes/admin/search.js')).default);
  });
  afterAll(async () => {
    await Ticket.destroy({where:{id:ids}});
    if (job) await Job.destroy({where:{id:job.id},force:true});
    if (owner) await User.destroy({where:{id:owner.id},force:true});
  });
  it('H16: el mismo código visible resuelve el UUID con o sin #, en ambas cajas', async () => {
    const c=codigoDelTrabajo(job.id);
    const auth={Authorization:`Bearer ${jwt.sign({id:owner.id,email:owner.email},process.env.JWT_SECRET!)}`};
    for (const id of [c,c.toLowerCase(),'#'+c,'#'+c.toLowerCase()]) {
      const r=await request(app).get('/api/admin/search').query({id}).set(auth);
      expect(r.status).toBe(200);
      expect(r.body.data.job.id).toBe(job.id);
      expect(r.body.data.job.statusLabel).toBe('Pausada: falta la fecha de fin');
    }
  });
  it('H14/H18: backup exacto, categorías convertidas y restauración sin perder mensajes', async () => {
    // setup.integration protege y recrea el esquema test. Jamás ejecutar contra staging.
    const original = [{sender:owner.id,message:'QA histórico ficticio',isAdminResponse:false}];
    for (const [i,category] of ['technical','billing','account','general'].entries()) {
      const ticket=await Ticket.create({ticketNumber:`TK-QA006-${i}`,subject:'QA migración',category,priority:'low',status:'open',createdBy:owner.id,messages:original} as any);
      ids.push(ticket.id);
    }
    // Las migraciones corren con el usuario dueño de la base (sequelize-cli), no con la conexión de la app, que con RLS actúa como doapp_app y no tiene DDL.
    const dueno = new Sequelize(process.env.DB_NAME!, process.env.DB_USER!, process.env.DB_PASSWORD!, { host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432), dialect: 'postgres', logging: false });
    const q=dueno.getQueryInterface();
    await mensajes.up(q);
    await categorias.up(q);
    try {
      for (const [i,cat] of ['support','payment','support','other'].entries()) {
        const ticket=await Ticket.findByPk(ids[i]);
        expect(ticket?.category).toBe(cat);
        const m:any=ticket?.messages[0];
        expect(m.author).toBe(owner.id);
        expect(Number.isFinite(Date.parse(m.createdAt))).toBe(true);
        expect(m.sender).toBeUndefined();
      }
    } finally {
      await categorias.down(q);
      await mensajes.down(q);
      await dueno.close();
    }
    for (const [i,cat] of ['technical','billing','account','general'].entries()) {
      const restored=await Ticket.findByPk(ids[i]);
      expect(restored?.category).toBe(cat);
      expect(restored?.messages).toEqual(original);
    }
  });
});
