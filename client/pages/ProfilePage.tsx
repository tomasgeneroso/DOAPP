import { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import useVisitaDePromocion from '../hooks/useVisitaDePromocion';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import { User } from '../types';
import { getCategoryById } from '../../shared/constants/categories';
import { etiquetaDeRubro } from '../../shared/perfiles/zonaDeTrabajo';
import { getImageUrl } from '../utils/imageUrl';
import ShareProfileModal from '../components/profile/ShareProfileModal';
import ImageEditorModal from '../components/profile/ImageEditorModal';
import MultipleRatings from '../components/user/MultipleRatings';
import InfoIcono from '../components/ui/InfoIcono';
import CredibilityBadge from '../components/CredibilityBadge';
import PhoneVerification from '../components/PhoneVerification';
import KycButton from '../components/KycButton';
import { diditEncendido } from '../utils/kycCallback';
import AttentionDot from '../components/AttentionDot';
import { usePendingTasks } from '../hooks/usePendingTasks';
import VerifiedBadge from '../components/VerifiedBadge';
import { CancellationMark } from '../components/CancellationLadder';
import { mostrarRating, periodoDelRating } from '../../shared/rating/display';
import TrabajoDeLaPublicacion from '../components/user/TrabajoDeLaPublicacion';
import CreatePost from '../components/user/CreatePost';
import TrabajosPublicados from '../components/profile/TrabajosPublicados';
import EtiquetadoEnElPerfil from '../components/profile/EtiquetadoEnElPerfil';
import HorarioDisponible from '../components/profile/HorarioDisponible';
import Pestanas from '../components/ui/Pestanas';
import { ofreceServicios } from '../../shared/cuenta/capacidades';
import PostComments from '../components/user/PostComments';
import ReportProfileModal from '../components/user/ReportProfileModal';
import ConfirmModal from '../components/ui/ConfirmModal';
import BiografiaDelPerfil from '../components/profile/BiografiaDelPerfil';
import useImageViewer from '../hooks/useImageViewer';
import { useAuth } from '../hooks/useAuth';
import Button from '../components/ui/Button';
import WorkerModeToggle from '../components/profile/WorkerModeToggle';
import ExperienciaDelPerfil, { InterruptorDeExperiencia, type ExperienciaPropia } from '../components/profile/ExperienciaDelPerfil';
import Transicion from '../components/ui/Transicion';
import type { PuestoDeExperiencia } from '../../shared/perfil/experiencia';
import CompartirResena from "../components/momentos/CompartirResena";
import AccionesDeResena from "../components/reviews/AccionesDeResena";
import {
  MapPin,
  Calendar,
  Briefcase,
  Star,
  Award,
  CheckCircle,
  Mail,
  Phone,
  Plus,
  FileText,
  Tag,
  Grid,
  MessageCircle,
  Flag,
  ShieldCheck,
  Camera,
  Upload,
  Gift,
  Copy,
  Check,
  Users,
  Share2,
  Link2,
  Send,
  X,
  ChevronRight,
  ArrowLeft,
  Quote,
  ExternalLink,
  Heart,
  Pencil,
  Trash2,
  Settings,
  Sparkles,
} from 'lucide-react';

export default function ProfilePage() {
  const { userId, username } = useParams<{ userId?: string; username?: string }>();
  const { t } = useTranslation();
  const { user: currentUser, token } = useAuth();
  // Reads the logged-in user, not the profile being viewed — only rendered
  // inside isOwnProfile().
  const profileTasks = usePendingTasks();
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  // Quien publicó puede editar o eliminar sus publicaciones desde su perfil (pedido del dueño, 2026-11-23).
  const [postABorrar, setPostABorrar] = useState<{ id: string; title?: string } | null>(null);
  const [borrandoPost, setBorrandoPost] = useState(false);
  const [errorAlBorrarPost, setErrorAlBorrarPost] = useState<string | null>(null);
  const borrarPost = async () => {
    if (!postABorrar) return;
    setBorrandoPost(true);
    setErrorAlBorrarPost(null);
    try {
      const r = await fetch(`/api/posts/${postABorrar.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw new Error(j.message || 'No se pudo eliminar.');
      setPosts((prev) => prev.filter((p) => String(p.id) !== String(postABorrar.id)));
      setPostABorrar(null);
    } catch (e: any) {
      setErrorAlBorrarPost(e?.message || 'No se pudo eliminar.');
    } finally {
      setBorrandoPost(false);
    }
  };
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [createPostType, setCreatePostType] = useState<'post' | 'article'>('post');
  const [selectedPostForComments, setSelectedPostForComments] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'posts' | 'articles'>('posts');
  const [mainTab, setMainTab] = useState<'jobs' | 'posts' | 'etiquetado'>('jobs');
  // Dentro de «Trabajos»: los que hizo como profesional o los que publicó como cliente.
  const [jobsView, setJobsView] = useState<'trabajados' | 'publicados'>('trabajados');
  const [completedJobs, setCompletedJobs] = useState<any[]>([]);
  const [completedJobsLoading, setCompletedJobsLoading] = useState(false);
  const [completedByCategory, setCompletedByCategory] = useState<Array<{
    id: string;
    label: string;
    icon: string;
    count: number;
    averageRating: number | null;
  }>>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [userReviews, setUserReviews] = useState<any[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [showReviewsModal, setShowReviewsModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showAvatarUpload, setShowAvatarUpload] = useState(false);
  const [showCoverUpload, setShowCoverUpload] = useState(false);
  // Image editor (rotate / crop / zoom) for avatar & cover before uploading
  const [imageEditor, setImageEditor] = useState<{ src: string; kind: 'avatar' | 'cover' } | null>(null);
  const [referralStats, setReferralStats] = useState<any>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [copiedProfileLink, setCopiedProfileLink] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareSearchQuery, setShareSearchQuery] = useState('');
  const [shareSearchResults, setShareSearchResults] = useState<User[]>([]);
  const [shareSearchLoading, setShareSearchLoading] = useState(false);
  const [shareSending, setShareSending] = useState(false);
  // Replaces native alert()
  const [notice, setNotice] = useState<{ text: string; tone: 'danger' | 'success' } | null>(null);
  // Engranaje del perfil propio y la experiencia/currículum (pedido del dueño, 2026-12-08). En el perfil propio se carga lo guardado aunque esté oculto.
  const [ajustesAbiertos, setAjustesAbiertos] = useState(false);
  const [experienciaPropia, setExperienciaPropia] = useState<ExperienciaPropia | null>(null);
  const [errorDeExperiencia, setErrorDeExperiencia] = useState<string | null>(null);
  const { openImage, viewer } = useImageViewer();

  // Determine which identifier to use
  // La dirección oficial es /profile/<usuario> (pedido del dueño, 2026-11-12). Si lo que viene en la dirección no es un id (UUID), es un usuario; las direcciones
  // viejas (/profile/<id> y /u/<usuario>) siguen funcionando y se redirigen solas.
  const profileIdentifier = username || userId;
  const esUuid = (v?: string) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
  const isUsernameRoute = !!username || (!!userId && !esUuid(userId));

  // Helper function to check if viewing own profile
  const isOwnProfile = () => {
    if (!currentUser || !user) return false;
    const currentUserId = currentUser.id;
    const profileUserId = user.id;
    return currentUserId === profileUserId;
  };

  // Si se llegó tocando la tarjeta promocionada de esta persona, se mide cuánto se queda quien mira y si le escribe (solo contadores del día, sin guardar quién es).
  const llegoDesdeLaTarjeta = !!(useLocation().state as { desdePromocion?: boolean } | null)?.desdePromocion;
  const visitaDePromocion = useVisitaDePromocion(llegoDesdeLaTarjeta && !isOwnProfile(), user?.id ? String(user.id) : null);

  useEffect(() => {
    fetchUserProfile();
    fetchReferralStats();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileIdentifier, currentUser]);

  useEffect(() => {
    if (user?.id || user?.id) {
      fetchPosts();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.id, viewMode]);

  // Perfil propio: lo que cargó de experiencia y currículum (aunque esté oculto), para el engranaje y el editor.
  useEffect(() => {
    if (!user?.id || !currentUser || String(currentUser.id) !== String(user.id)) {
      setExperienciaPropia(null);
      return;
    }
    let vigente = true;
    setErrorDeExperiencia(null);
    fetch('/api/users/me/experiencia', { credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : undefined })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!vigente) return;
        if (r.ok && d?.success) setExperienciaPropia(d.data as ExperienciaPropia);
        else setErrorDeExperiencia(d?.message || 'No pudimos cargar tu experiencia. Recargá la página para probar de nuevo.');
      })
      .catch(() => vigente && setErrorDeExperiencia('Sin conexión: no pudimos cargar tu experiencia. Recargá la página para probar de nuevo.'));
    return () => {
      vigente = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, currentUser?.id]);

  // Track profile view (logged-in viewer, not own profile) — feeds the Crecimiento funnel
  useEffect(() => {
    const viewedId = user?.id;
    if (!viewedId || !currentUser || !token || isOwnProfile()) return;
    fetch('/api/user-analytics/profile-view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ profileUserId: viewedId, referrer: document.referrer || undefined }),
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.id, currentUser]);

  const fetchPosts = async () => {
    const userIdForPosts = user?.id || user?.id;
    if (!userIdForPosts) return;

    try {
      setPostsLoading(true);
      // sinTrabajos=1: la publicación de un trabajo que HIZO esta persona no va en «Publicaciones»; se ve en Trabajos → Trabajados y en «Etiquetado» (pedido del dueño, 2026-12-08).
      // La de quien contrató el trabajo y lo compartió sí se queda en sus «Publicaciones» (2026-12-10).
      const response = await fetch(`/api/posts?userId=${userIdForPosts}&type=${viewMode === 'articles' ? 'article' : 'post'}&sinTrabajos=1`, {
        credentials: 'include',
      });
      const data = await response.json();

      if (data.success) {
        setPosts(data.posts);
      }
    } catch (err: any) {
      console.error('Error fetching posts:', err);
    } finally {
      setPostsLoading(false);
    }
  };

  const fetchUserProfile = async () => {
    if (!profileIdentifier) return;

    try {
      setLoading(true);
      // Use different API endpoint based on route type
      const endpoint = isUsernameRoute
        ? `/api/users/u/${encodeURIComponent(profileIdentifier)}`
        : `/api/users/${profileIdentifier}`;

      const response = await fetch(endpoint, {
        credentials: 'include',
      });
      const data = await response.json();

      if (data.success) {
        setUser(data.user);

        // Si se entró por el id (o por /u/<usuario>) y la persona tiene usuario, la dirección pasa a /profile/<usuario>.
        if (data.user.username && (!isUsernameRoute || !!username || String(profileIdentifier).toLowerCase() !== String(data.user.username).toLowerCase())) {
          navigate({ pathname: `/profile/${data.user.username}`, search: window.location.search }, { replace: true });
          return;
        }

        // Fetch completed jobs using the user's ID
        fetchCompletedJobs(data.user.id);
      } else {
        setError(data.message || 'Error al cargar el perfil');
      }
    } catch (err: any) {
      setError('Error al cargar el perfil del usuario');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchCompletedJobs = async (userIdToFetch?: string, category?: string | null) => {
    const idToUse = userIdToFetch || user?.id || userId;
    if (!idToUse) return;

    try {
      setCompletedJobsLoading(true);

      // Fetch completed jobs by category stats (for sidebar)
      if (!category) {
        const categoryResponse = await fetch(`/api/users/${idToUse}/completed-by-category`, {
          credentials: 'include',
        });
        const categoryData = await categoryResponse.json();

        if (categoryData.success) {
          setCompletedByCategory(categoryData.categories || []);
        }
      }

      // Fetch completed jobs list with optional category filter
      const categoryParam = category ? `&category=${category}` : '';
      const jobHeaders: Record<string, string> = {};
      if (token) jobHeaders['Authorization'] = `Bearer ${token}`;
      const response = await fetch(`/api/users/${idToUse}/completed-jobs?publicados=1&limit=20${categoryParam}`, {
        credentials: 'include',
        headers: jobHeaders,
      });
      const data = await response.json();

      if (data.success) {
        setCompletedJobs(data.contracts || data.jobs || []);
      }
    } catch (err: any) {
      console.error('Error fetching completed jobs:', err);
    } finally {
      setCompletedJobsLoading(false);
    }
  };

  const fetchUserReviews = async (userIdToFetch?: string) => {
    const idToUse = userIdToFetch || user?.id || userId;
    if (!idToUse) return;

    try {
      setReviewsLoading(true);
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const response = await fetch(`/api/reviews/user/${idToUse}?limit=50`, {
        credentials: 'include',
        headers,
      });
      const data = await response.json();

      if (data.success) {
        setUserReviews(data.reviews || data.data || []);
      }
    } catch (err: any) {
      console.error('Error fetching reviews:', err);
    } finally {
      setReviewsLoading(false);
    }
  };

  const handleCategoryClick = (categoryId: string) => {
    if (selectedCategory === categoryId) {
      // Deselect if clicking same category
      setSelectedCategory(null);
      fetchCompletedJobs(user?.id, null);
    } else {
      setSelectedCategory(categoryId);
      fetchCompletedJobs(user?.id, categoryId);
    }
  };

  const fetchReferralStats = async () => {
    // Solo cargar si es el perfil propio
    if (!currentUser) return;
    const isOwn =
      (userId && (currentUser.id === userId || currentUser.username === userId)) ||
      (username && currentUser.username === username);
    if (!isOwn) return;

    try {
      const response = await fetch('/api/referrals/stats', {
        credentials: 'include',
      });
      const data = await response.json();

      if (data.success) {
        setReferralStats(data.stats);
      }
    } catch (err: any) {
      console.error('Error fetching referral stats:', err);
    }
  };

  const copyReferralCode = () => {
    if (referralStats?.referralCode) {
      navigator.clipboard.writeText(referralStats.referralCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  // Generate profile URL
  const getProfileUrl = () => {
    const baseUrl = window.location.origin;
    if (user?.username) {
      return `${baseUrl}/profile/${user.username}`;
    }
    return `${baseUrl}/profile/${user?.id}`;
  };

  // Copy profile link
  const copyProfileLink = async () => {
    const url = getProfileUrl();
    await navigator.clipboard.writeText(url);
    setCopiedProfileLink(true);
    setTimeout(() => setCopiedProfileLink(false), 2000);
    setShowShareMenu(false);

    // Track share event
    if (user?.id) {
      try {
        await fetch(`/api/users/${user.id}/track-share`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ type: 'copy_link' }),
        });
      } catch (err) {
        console.error('Error tracking share:', err);
      }
    }
  };

  // Search users to share with
  const searchUsersToShare = async (query: string) => {
    if (!query || query.length < 2) {
      setShareSearchResults([]);
      return;
    }

    try {
      setShareSearchLoading(true);
      const response = await fetch(`/api/users/search?q=${encodeURIComponent(query)}&limit=10`, {
        credentials: 'include',
      });
      const data = await response.json();
      if (data.success) {
        // Filter out the profile owner and current user
        const filtered = data.users.filter((u: User) =>
          u.id !== user?.id &&
          u.id !== currentUser?.id &&
          u.id !== user?.id &&
          u.id !== currentUser?.id
        );
        setShareSearchResults(filtered);
      }
    } catch (err) {
      console.error('Error searching users:', err);
    } finally {
      setShareSearchLoading(false);
    }
  };

  // Share profile via private message
  const shareProfileToUser = async (targetUser: User) => {
    if (!user) return;

    try {
      setShareSending(true);

      // Create or get conversation with target user
      // El servidor pide `participantId` (UN id), no una lista: con `participants` respondía 400 y el perfil nunca se podía compartir por mensaje.
      const convResponse = await fetch('/api/chat/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ participantId: targetUser.id }),
      });
      const convData = await convResponse.json().catch(() => null);

      const conversationId = convData?.conversation?.id;
      if (!convData?.success || !conversationId) {
        throw new Error(convData?.message || 'No se pudo crear la conversación');
      }

      // Send message with profile link
      const profileUrl = getProfileUrl();
      const message = `Te comparto el perfil de ${user.name}: ${profileUrl}`;

      const msgResponse = await fetch(`/api/chat/conversations/${conversationId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          content: message,
          type: 'profile_share',
          metadata: {
            sharedUserId: user.id,
            sharedUserName: user.name,
            sharedUserAvatar: user.avatar,
            sharedUserUsername: user.username,
          },
        }),
      });
      const msgData = await msgResponse.json().catch(() => null);
      // Antes no se miraba la respuesta: si el mensaje no salía, igual se decía «Perfil compartido».
      if (!msgData?.success) {
        throw new Error(msgData?.message || 'No se pudo enviar el mensaje');
      }

      // Track share event (una estadística: si falla, el perfil ya se compartió)
      await fetch(`/api/users/${user.id}/track-share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ type: 'private_message', targetUserId: targetUser.id }),
      }).catch(() => undefined);

      setShowShareModal(false);
      setShareSearchQuery('');
      setShareSearchResults([]);

      // Show success notification
      setNotice({ text: t('profile.sharedWith', 'Perfil compartido con {{name}}', { name: targetUser.name }), tone: 'success' });
    } catch (err) {
      console.error('Error sharing profile:', err);
      setNotice({ text: t('profile.errorSharing', 'Error al compartir el perfil'), tone: 'danger' });
    } finally {
      setShareSending(false);
    }
  };

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      searchUsersToShare(shareSearchQuery);
    }, 300);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareSearchQuery]);

  const handleStartChat = async () => {
    // Use the loaded profile's actual ID, not the URL param (which can be a username)
    const participantId = user?.id;
    if (!participantId || !token) return;
    // Quien llegó desde la tarjeta promocionada y escribe: esa visita terminó en una consulta.
    visitaDePromocion.anotarContacto();

    try {
      const response = await fetch('/api/chat/conversations/find-or-create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ participantId }),
      });

      const data = await response.json();

      if (data.success) {
        const convId = data.data?.id || data.conversation?.id;
        if (convId) {
          navigate(`/messages/${convId}`);
        }
      } else {
        console.error('Error starting chat:', data.message);
      }
    } catch (err: any) {
      console.error('Error starting chat:', err);
    }
  };

  // Open the editor (rotate/crop/zoom) with the picked file instead of uploading directly.
  const handlePickImage = (e: React.ChangeEvent<HTMLInputElement>, kind: 'avatar' | 'cover') => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    setImageEditor({ src: URL.createObjectURL(file), kind });
  };

  const handleUploadAvatar = async (blob: Blob) => {
    const formData = new FormData();
    formData.append('avatar', blob, 'avatar.jpg');

    try {
      const response = await fetch('/api/auth/upload-avatar', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });

      const data = await response.json();

      if (data.success) {
        setUser({ ...user!, avatar: data.avatar });
        setShowAvatarUpload(false);
      }
    } catch (err: any) {
      console.error('Error uploading avatar:', err);
    }
  };

  const handleUploadCover = async (blob: Blob) => {
    const formData = new FormData();
    formData.append('cover', blob, 'cover.jpg');

    try {
      const response = await fetch('/api/auth/upload-cover', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });

      const data = await response.json();

      if (data.success) {
        setUser({ ...user!, coverImage: data.coverImage });
        setShowCoverUpload(false);
      }
    } catch (err: any) {
      console.error('Error uploading cover:', err);
    }
  };

  const closeEditor = () => {
    if (imageEditor) URL.revokeObjectURL(imageEditor.src);
    setImageEditor(null);
  };

  const handleEditorConfirm = async (blob: Blob) => {
    if (!imageEditor) return;
    if (imageEditor.kind === 'avatar') await handleUploadAvatar(blob);
    else await handleUploadCover(blob);
    closeEditor();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sky-500 mx-auto"></div>
          <p className="mt-4 text-slate-600 dark:text-slate-400">{t('common.loading')}</p>
        </div>
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <p className="text-red-600 dark:text-red-400">{error || 'Usuario no encontrado'}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <title>{user.name} - Perfil | DOAPP</title>
        <meta name="description" content={`Perfil de ${user.name} en DOAPP`} />
      </Helmet>

      <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
        <div className="container mx-auto px-4 py-8 max-w-6xl">
          {/* Header Section */}
          {/* Sin overflow-hidden: recortaba el menú de «Compartir», que se despliega hacia abajo desde esta tarjeta. La portada lleva sus propias esquinas redondeadas. */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 mb-8">
            {/* Cover Image */}
            <div
              className={`h-48 rounded-t-2xl bg-gradient-to-r from-sky-500 to-blue-600 relative bg-cover bg-center ${user.coverImage ? 'cursor-zoom-in' : ''}`}
              style={{ backgroundImage: user.coverImage ? `url(${getImageUrl(user.coverImage)})` : undefined }}
              onClick={() => user.coverImage && openImage(getImageUrl(user.coverImage), user.name)}
            >
              {/* Upload Cover Button (own profile only) */}
              {isOwnProfile() && (
                <div className="absolute top-4 left-4" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="file"
                    id="cover-upload"
                    accept="image/*"
                    onChange={(e) => handlePickImage(e, 'cover')}
                    className="hidden"
                  />
                  <label
                    htmlFor="cover-upload"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/50 hover:bg-black/70 text-white text-sm font-medium cursor-pointer transition-colors backdrop-blur-sm"
                  >
                    <Camera className="w-4 h-4" />
                    {t('profile.changeCover', 'Change Cover')}
                  </label>
                </div>
              )}

              {/* Badges de membresía */}
              <div className="absolute top-4 right-4 flex flex-col gap-2">
                {user.membershipTier === 'pro' && user.hasMembership && (
                  <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gradient-to-r from-purple-600 to-blue-600 text-white text-sm font-bold shadow-lg">
                    <Star className="w-4 h-4 fill-current" />
                    MIEMBRO PRO
                  </span>
                )}
                {user.hasFamilyPlan && (
                  <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gradient-to-r from-pink-500 to-rose-500 text-white text-sm font-bold shadow-lg">
                    <Users className="w-4 h-4" />
                    PLAN FAMILIA
                  </span>
                )}
              </div>
            </div>

            {/* Profile Info */}
            <div className="px-8 pb-8">
              <div className="flex flex-col md:flex-row gap-6 items-start">
                {/* Avatar */}
                <div className="relative -mt-16 mb-4 md:mb-0 group">
                  {user.avatar ? (
                    <img
                      src={getImageUrl(user.avatar)}
                      alt={user.name}
                      onClick={() => openImage(getImageUrl(user.avatar!), user.name)}
                      className="w-32 h-32 rounded-2xl object-cover border-4 border-white dark:border-slate-800 shadow-lg cursor-zoom-in"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; (e.target as HTMLImageElement).nextElementSibling?.classList.remove('hidden'); }}
                    />
                  ) : null}
                  <div className={`w-32 h-32 rounded-2xl border-4 border-white dark:border-slate-800 shadow-lg bg-sky-500 flex items-center justify-center text-white text-4xl font-bold ${user.avatar ? 'hidden' : ''}`}>
                    {user.name?.charAt(0)?.toUpperCase() || '?'}
                  </div>
                  {user.isVerified && (
                    <div className="absolute -bottom-2 -right-2 bg-green-500 rounded-full p-2 border-4 border-white dark:border-slate-800">
                      <CheckCircle className="w-5 h-5 text-white" />
                    </div>
                  )}

                  {/* Upload Avatar Button (own profile only) */}
                  {isOwnProfile() && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity">
                      <input
                        type="file"
                        id="avatar-upload"
                        accept="image/*"
                        onChange={(e) => handlePickImage(e, 'avatar')}
                        className="hidden"
                      />
                      <label
                        htmlFor="avatar-upload"
                        className="p-3 bg-white dark:bg-slate-800 rounded-full cursor-pointer hover:scale-110 transition-transform"
                      >
                        <Camera className="w-5 h-5 text-slate-900 dark:text-white" />
                      </label>
                    </div>
                  )}
                </div>

                {/* User Info */}
                <div className="flex-1 pt-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
                    {/* flex-1 min-w-0: ocupa el ancho que queda (antes medía lo mismo que el nombre y la biografía salía angosta). */}
                    <div className="min-w-0 flex-1">
                      <h1 className="text-3xl font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-2">
                        {user.name}
                        {(user as any).dniVerified && <VerifiedBadge size={22} />}
                      </h1>
                      {/* Una sola cuenta para todo: la insignia pública dice solo si ofrece sus servicios como profesional (shared/cuenta/capacidades.ts). */}
                      {ofreceServicios((user as any).role) && (
                        <div className="flex flex-wrap items-center gap-2 mb-3">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 dark:bg-emerald-900/30 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300" data-testid="insignia-ofrece-servicios">
                            <Briefcase className="w-3.5 h-3.5" />
                            {t('profile.offeringBadge', 'Ofrece sus servicios')}
                          </span>
                        </div>
                      )}
                      {(user as any).credibility && (
                        <div className="mb-3">
                          <CredibilityBadge credibility={(user as any).credibility} variant="compact" />
                        </div>
                      )}
                      {/* Marca de cancelaciones (T&C 9.4). Es pública a propósito. */}
                      {(user as any).cancellationMarkUntil && (
                        <div className="mb-3 max-w-md">
                          <CancellationMark until={(user as any).cancellationMarkUntil} />
                        </div>
                      )}
                      {/* La biografía se escribe y se ve desde acá, en una sección que se despliega. */}
                      <BiografiaDelPerfil
                        bio={user.bio}
                        esPropio={isOwnProfile()}
                        token={token}
                        alGuardar={(nueva) => setUser({ ...(user as any), bio: nueva })}
                      />
                      {/* Rubros en los que trabaja, con su profesión, y dónde (pedido del dueño, 2026-12-08: «mostrar en perfil los rubros en los que trabajo»).
                          Antes eran chips sin título y no se reconocían; en el perfil propio, si ofrece servicios y no eligió rubros, se le ofrece elegirlos. */}
                      {(() => {
                        const u = user as any;
                        const rubros: string[] = u.workAnyCategory ? [] : ((u.workCategories as string[] | undefined) || []);
                        const tieneRubros = !!u.workAnyCategory || rubros.length > 0;
                        const propioSinRubros = isOwnProfile() && ofreceServicios(u.role) && !tieneRubros;
                        const profesion = typeof u.profession === 'string' ? u.profession.trim() : '';
                        const mostrarRubros = tieneRubros || propioSinRubros || (!!profesion && ofreceServicios(u.role));
                        const mostrarZona = (tieneRubros || u.workZones?.length > 0) && !!(u.city || u.workRadiusKm || u.workZones?.length > 0);
                        if (!mostrarRubros && !mostrarZona) return null;
                        return (
                        <div className="mt-3 max-w-2xl space-y-2" data-testid="rubros-y-zona">
                          {mostrarRubros && (
                            <div data-testid="rubros-del-perfil">
                              <p className="mb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">{isOwnProfile() ? 'Rubros en los que trabajás' : 'Rubros en los que trabaja'}</p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {profesion && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" data-testid="profesion-del-perfil">
                                    <Briefcase className="h-3 w-3" aria-hidden="true" /> {profesion}
                                  </span>
                                )}
                                {u.workAnyCategory ? (
                                  <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 dark:bg-sky-900/30 dark:text-sky-300" data-testid="rubro-del-perfil">Cualquier rubro</span>
                                ) : (
                                  rubros.map((id) => (
                                    <span key={id} className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 dark:bg-sky-900/30 dark:text-sky-300" data-testid="rubro-del-perfil">{etiquetaDeRubro(id)}</span>
                                  ))
                                )}
                                {propioSinRubros && (
                                  <Link to="/settings?tab=address" className="inline-flex items-center gap-1 rounded-full border border-dashed border-sky-400 px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50 dark:border-sky-600 dark:text-sky-300 dark:hover:bg-sky-900/30" data-testid="elegir-mis-rubros">
                                    <Plus className="h-3 w-3" aria-hidden="true" /> Elegir mis rubros
                                  </Link>
                                )}
                              </div>
                            </div>
                          )}
                          {mostrarZona && (
                            <div className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300" data-testid="donde-trabaja">
                              <p className="mb-1 flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100">
                                <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> Dónde trabaja
                              </p>
                              <p>
                                {user.name?.split(' ')[0] || 'Esta persona'} puede trabajar en{' '}
                                <strong>{[(user as any).city, ...(((user as any).workZones as Array<{ name: string }> | undefined) || []).map((z) => z.name)].filter(Boolean).join(', ') || 'su zona'}</strong>
                                {(user as any).workRadiusKm ? <> y hasta <strong>{(user as any).workRadiusKm} km</strong> a la redonda de su domicilio</> : null}.
                                {(((user as any).workZones as Array<{ enMapa?: boolean }> | undefined) || []).some((z) => z.enMapa) ? ' Algunas zonas las marcó en un mapa.' : ''}
                              </p>
                              <p className="mt-1">¿Tu trabajo es en <strong>otra zona</strong>? Escribile para consultarle: muchas veces se puede arreglar.</p>
                            </div>
                          )}
                        </div>
                        );
                      })()}
                      {/* El horario disponible, si la persona lo hizo público (el servidor no lo manda si es privado) */}
                      {(user as any).isAvailabilityPublic && <HorarioDisponible tramos={(user as any).availabilitySchedule?.slots} nombre={user.name} />}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex gap-2.5 flex-wrap">
                      {/* Share Button */}
                      <div className="relative">
                        <button
                          onClick={() => setShowShareMenu(!showShareMenu)}
                          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200 active:scale-95 ${
                            copiedProfileLink
                              ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-600 dark:text-green-400'
                              : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-800 dark:hover:text-white'
                          }`}
                        >
                          {copiedProfileLink ? (
                            <>
                              <Check className="w-4 h-4" />
                              <span>{t('common.copied', 'Copiado')}</span>
                            </>
                          ) : (
                            <>
                              <Share2 className="w-4 h-4" />
                              <span>{t('common.share')}</span>
                            </>
                          )}
                        </button>

                        {/* Share Menu Dropdown */}
                        {showShareMenu && (
                          <div className="absolute right-0 top-full mt-2 w-56 bg-white dark:bg-slate-800 rounded-xl shadow-xl shadow-slate-900/10 border border-slate-200 dark:border-slate-700 z-[100] animate-dropdownIn">
                            <button
                              onClick={copyProfileLink}
                              className="w-full px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors text-left"
                            >
                              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-700">
                                <Link2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                              </div>
                              <div>
                                <p className="font-medium text-slate-900 dark:text-white text-sm">{t('profile.copyLink', 'Copiar enlace')}</p>
                                <p className="text-xs text-slate-400">{t('profile.copyLinkDesc', 'Copiar link del perfil')}</p>
                              </div>
                            </button>
                            {currentUser && (
                              <button
                                onClick={() => { setShowShareMenu(false); setShowShareModal(true); }}
                                className="w-full px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors text-left border-t border-slate-100 dark:border-slate-700/60"
                              >
                                <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-sky-50 dark:bg-sky-900/30">
                                  <Send className="w-4 h-4 text-sky-500" />
                                </div>
                                <div>
                                  <p className="font-medium text-slate-900 dark:text-white text-sm">{t('profile.sendByMessage', 'Enviar por mensaje')}</p>
                                  <p className="text-xs text-slate-400">{t('profile.shareWithUser', 'Compartir con un usuario')}</p>
                                </div>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Perfil propio: «Ofrezco mis servicios» (solo el botón y su «i») y el engranaje para configurar lo que muestra el perfil (pedido del dueño, 2026-12-08). */}
                      {isOwnProfile() && (
                        <>
                          <WorkerModeToggle />
                          <button
                            type="button"
                            onClick={() => setAjustesAbiertos((v) => !v)}
                            aria-expanded={ajustesAbiertos}
                            aria-controls="ajustes-del-perfil"
                            aria-label="Configurar el perfil"
                            title="Configurar el perfil"
                            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-all duration-200 active:scale-95 ${
                              ajustesAbiertos
                                ? 'border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-200'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                            }`}
                            data-testid="engranaje-del-perfil"
                          >
                            <Settings className={`h-4 w-4 transition-transform motion-reduce:transition-none ${ajustesAbiertos ? 'rotate-45' : ''}`} aria-hidden="true" />
                          </button>
                        </>
                      )}

                      {/* Chat & Report Buttons (if not own profile) */}
                      {currentUser && !isOwnProfile() && (
                        <>
                          <button
                            onClick={handleStartChat}
                            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-sky-500/25 hover:from-sky-400 hover:to-blue-500 hover:shadow-sky-500/35 transition-all duration-200 active:scale-95"
                          >
                            <MessageCircle className="w-4 h-4" />
                            <span>{t('profile.chat', 'Chat')}</span>
                          </button>
                          <button
                            onClick={() => setShowReportModal(true)}
                            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400 hover:border-red-200 dark:hover:border-red-800/60 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400 transition-all duration-200 active:scale-95"
                            title={t('profile.report', 'Reportar')}
                          >
                            <Flag className="w-4 h-4" />
                            <span className="hidden sm:inline">{t('profile.report', 'Reportar')}</span>
                          </button>
                        </>
                      )}
                      {/* Admin: jump to this user's info & config in the admin panel */}
                      {(currentUser as any)?.adminRole && (
                        <button
                          onClick={() => navigate(`/admin/users?search=${encodeURIComponent(user.id || '')}`)}
                          className="inline-flex items-center gap-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 px-4 py-2.5 text-sm font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-all duration-200 active:scale-95"
                          title="Ver información y configuración del usuario (admin)"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span className="hidden sm:inline">Admin: ver info</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Stats Row */}
                  <div className="flex flex-wrap gap-6 text-sm">
                    <div className="flex items-center gap-2">
                      <Briefcase className="w-4 h-4 text-slate-400" />
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {user.completedJobs}
                      </span>
                      <span className="text-slate-600 dark:text-slate-400">
                        {t('profile.completedJobs')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Star className="w-4 h-4 text-amber-500 fill-current" />
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {mostrarRating(user.rating, user.reviewsCount).texto}
                      </span>
                      {mostrarRating(user.rating, user.reviewsCount).tieneCalificacion && (
                        <span className="text-slate-600 dark:text-slate-400">
                          ({user.reviewsCount || 0} {t('profile.reviews')})
                          {periodoDelRating((user as any).ratingBreakdown, user.reviewsCount) && (
                            <span className="ml-1 text-xs text-slate-500 dark:text-slate-500">
                              · {periodoDelRating((user as any).ratingBreakdown, user.reviewsCount)}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-slate-400" />
                      <span className="text-slate-600 dark:text-slate-400">
                        {t('profile.memberSince')} {(user as any).createdAt ? new Date((user as any).createdAt).getFullYear() : ''}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Panel del engranaje (perfil propio): qué secciones muestra el perfil y dónde se cambia el resto. */}
          {isOwnProfile() && (
            <Transicion mostrar={ajustesAbiertos} className="mb-6">
              {ajustesAbiertos && (
                <section id="ajustes-del-perfil" aria-label="Configurar el perfil" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800" data-testid="ajustes-del-perfil">
                  <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                    <Settings className="h-4 w-4" aria-hidden="true" /> Configurar el perfil
                  </h2>
                  {errorDeExperiencia ? (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">{errorDeExperiencia}</p>
                  ) : (
                    <InterruptorDeExperiencia propia={experienciaPropia} token={token} alCambiar={setExperienciaPropia} />
                  )}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-3 text-sm dark:border-slate-700">
                    <Link to="/settings?tab=address" className="font-medium text-sky-700 hover:underline dark:text-sky-300">Rubros y zona de trabajo →</Link>
                    <Link to="/settings?tab=profession" className="font-medium text-sky-700 hover:underline dark:text-sky-300">Profesión y matrícula →</Link>
                    <Link to="/settings" className="font-medium text-sky-700 hover:underline dark:text-sky-300">Datos y foto →</Link>
                  </div>
                </section>
              )}
            </Transicion>
          )}

          {/* Credibility & verification (own profile only) */}
          {isOwnProfile() && (user as any).credibility && (
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-5 mb-6 space-y-4">
              <CredibilityBadge credibility={(user as any).credibility} variant="full" />
              {/* Con la verificación de Didit apagada (solo se pide el DNI) no hay nada que verificar ni funciones limitadas por eso */}
              {!(user as any).dniVerified && diditEncendido(currentUser) && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                  <p className="font-semibold mb-1">Tu identidad todavía no está verificada</p>
                  <p className="mb-1">Con tu identidad verificada vas a poder:</p>
                  <ul className="list-disc pl-5 space-y-0.5 text-xs">
                    <li><strong>Publicar</strong> los trabajos que creás.</li>
                    <li><strong>Postularte</strong> a trabajos.</li>
                    <li><strong>Cobrar</strong> y <strong>retirar</strong> dinero.</li>
                    <li>Mientras tanto, ya podés crear borradores, navegar y <strong>escribir en el blog</strong>.</li>
                  </ul>
                </div>
              )}
              {!(user as any).dniVerified && diditEncendido(currentUser) && (
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">Verificá tu identidad</h3>
                  <KycButton verified={(user as any).dniVerified} kycStatus={(user as any).kycStatus} />
                </div>
              )}
              {/* Con la versión real: en la beta el servidor no ofrece la verificación del teléfono (capabilities.phoneVerification) */}
              {!(user as any).phoneVerified && (currentUser as any)?.capabilities?.phoneVerification && (
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">Verificá tu teléfono</h3>
                  <PhoneVerification
                    // Del usuario logueado, no del perfil cargado: el endpoint
                    // publico ya no devuelve el telefono de nadie.
                    phone={(currentUser as any)?.phone}
                    verified={(user as any).phoneVerified}
                    onVerified={() => setUser({ ...(user as any), phoneVerified: true })}
                  />
                </div>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Subí tu DNI, selfie{(user as any).credibility.isProfessional ? ', matrícula y seguro' : ''} desde{' '}
                <Link
                  to="/settings?tab=verification#verificacion"
                  className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 hover:underline font-medium"
                >
                  Configuración
                  {profileTasks.hasPending && (
                    <AttentionDot
                      priority={profileTasks.highestPriority}
                      count={profileTasks.pending.length}
                    />
                  )}
                </Link>{' '}
                para subir tu credibilidad.
              </p>
            </div>
          )}

          {/* Grid Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Left Column - Ratings and Info */}
            <div className="lg:col-span-1 space-y-6">
              {/* Ratings Card */}
              <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {t('profile.ratings.title')}
                    <InfoIcono ayuda="Puntuaciones" className="ml-2" />
                  </h2>
                  {(user.reviewsCount || 0) > 0 && (
                    <button
                      onClick={() => {
                        fetchUserReviews();
                        setShowReviewsModal(true);
                      }}
                      className="text-sm text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
                    >
                      {t('profile.viewReviews', 'View reviews')}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <MultipleRatings user={user} showAll={true} />
                {(user.reviewsCount || 0) > 0 && (
                  <button
                    onClick={() => {
                      fetchUserReviews();
                      setShowReviewsModal(true);
                    }}
                    className="mt-4 w-full py-2 px-4 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 transition-colors flex items-center justify-center gap-2"
                  >
                    <Quote className="w-4 h-4" />
                    {t('profile.viewOpinions', { count: user.reviewsCount || 0, defaultValue: 'See {{count}} reviews' })}
                  </button>
                )}
              </div>

              {/* Completed Jobs by Category Section (va antes que el código de invitación: pedido del dueño, 2026-12-08) */}
              <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 p-6" data-testid="tarjeta-por-categoria">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-4">
                  {t('profile.completedByCategory', 'Completed Jobs by Category')}
                </h2>
                {completedByCategory.length === 0 ? (
                  <div className="text-center py-8">
                    <div className="w-12 h-12 rounded-full bg-orange-100 dark:bg-orange-900/20 mx-auto mb-3 flex items-center justify-center">
                      <Star className="w-6 h-6 text-orange-500" />
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">
                      {isOwnProfile()
                        ? t('profile.categoriesWillAppear', 'Every category you master will appear here!')
                        : t('profile.specialtiesWillAppear', 'Specialties will appear with each completed job.')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {/* All categories button */}
                    <button
                      onClick={() => {
                        setSelectedCategory(null);
                        fetchCompletedJobs(user?.id, null);
                      }}
                      className={`w-full flex items-center justify-between p-3 rounded-lg transition-colors ${
                        selectedCategory === null
                          ? 'bg-sky-100 dark:bg-sky-900/30 border-2 border-sky-500'
                          : 'bg-slate-50 dark:bg-slate-700/50 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">📋</span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {t('profile.allJobs', 'All jobs')}
                        </span>
                      </div>
                      <ChevronRight className="w-5 h-5 text-slate-400" />
                    </button>

                    {completedByCategory.map((category) => (
                      <button
                        key={category.id}
                        onClick={() => handleCategoryClick(category.id)}
                        className={`w-full flex items-center justify-between p-3 rounded-lg transition-colors ${
                          selectedCategory === category.id
                            ? 'bg-sky-100 dark:bg-sky-900/30 border-2 border-sky-500'
                            : 'bg-slate-50 dark:bg-slate-700/50 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-2xl">{category.icon}</span>
                          <div className="text-left">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {(() => { const cat = getCategoryById(category.id); return cat ? t(cat.labelKey, cat.label) : category.label; })()}
                            </span>
                            <span className="ml-2 text-sm text-sky-600 dark:text-sky-400 font-medium">
                              ({category.count})
                            </span>
                            {category.averageRating !== null && (
                              <div className="flex items-center gap-1 mt-1">
                                <Star className="w-3 h-3 text-amber-400 fill-current" />
                                <span className="text-xs text-slate-600 dark:text-slate-400">
                                  {category.averageRating.toFixed(1)}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-slate-400" />
                      </button>
                    ))}
                  </div>
                )}
                {/* «Ver lo que construiste este año» vive junto a lo que hizo (antes iba debajo del interruptor de servicios: pedido del dueño, 2026-12-08). */}
                {isOwnProfile() && ofreceServicios((user as any)?.role) && (
                  <Link
                    to="/mi-resumen"
                    className="mt-4 flex items-center justify-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200 dark:hover:bg-sky-900"
                    data-testid="enlace-mi-resumen"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" /> Ver lo que construiste este año
                  </Link>
                )}
              </div>

              {/* Referral Code Card - Only show on own profile */}
              {isOwnProfile() && referralStats && (
                <div className="bg-gradient-to-br from-purple-500 to-pink-600 rounded-xl shadow-sm p-6 text-white" data-testid="tarjeta-codigo-de-invitacion">
                  <div className="flex items-center gap-3 mb-4">
                    <Gift className="h-6 w-6" />
                    <h2 className="text-xl font-bold">
                      {t('profile.invitationCode', 'Invitation Code')}
                    </h2>
                  </div>

                  <div className="bg-white/10 backdrop-blur-sm rounded-lg p-4 mb-4">
                    <p className="text-sm text-white/80 mb-2">{t('profile.yourCode', 'Your code:')}</p>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-2xl font-bold tracking-wider">
                        {referralStats.referralCode}
                      </p>
                      <button
                        onClick={copyReferralCode}
                        className="p-2 bg-white/20 hover:bg-white/30 rounded-lg transition-colors"
                        title="Copiar código"
                      >
                        {copiedCode ? (
                          <Check className="h-5 w-5" />
                        ) : (
                          <Copy className="h-5 w-5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-white/10 backdrop-blur-sm rounded-lg p-3">
                      <div className="flex items-center gap-2 mb-1">
                        <Users className="h-4 w-4" />
                        <p className="text-sm text-white/80">{t('profile.totalReferrals', 'Total referrals')}</p>
                      </div>
                      <p className="text-2xl font-bold">{referralStats.totalReferrals || 0}</p>
                    </div>
                    <div className="bg-white/10 backdrop-blur-sm rounded-lg p-3">
                      <div className="flex items-center gap-2 mb-1">
                        <Gift className="h-4 w-4" />
                        <p className="text-sm text-white/80">{t('dashboard.freeContracts', 'Free contracts')}</p>
                      </div>
                      <p className="text-2xl font-bold">{referralStats.freeContractsRemaining || 0}</p>
                    </div>
                  </div>

                  <div className="mt-4 text-center">
                    <a
                      href="/referrals"
                      className="text-sm text-white/90 hover:text-white underline"
                    >
                      {t('profile.viewFullDetails', 'View full details')} →
                    </a>
                  </div>
                </div>
              )}

            </div>

            {/* Right Column - Content with Tabs */}
            <div className="lg:col-span-2 space-y-6">
              {/* Experiencia y currículum: opcional, se enciende desde el engranaje (pedido del dueño, 2026-12-08). Regla: shared/perfil/experiencia.ts. */}
              {user?.id && (
                isOwnProfile() ? (
                  <ExperienciaDelPerfil userId={String(user.id)} nombre={user.name} token={token} conSesion propia={experienciaPropia} alCambiarPropia={setExperienciaPropia} />
                ) : (
                  <ExperienciaDelPerfil
                    userId={String(user.id)}
                    nombre={user.name}
                    token={token}
                    conSesion={!!currentUser}
                    experiencia={(user as any).experiencia as PuestoDeExperiencia[] | undefined}
                    tieneCurriculum={!!(user as any).tieneCurriculum}
                  />
                )
              )}

              {/* Tabs */}
              <Pestanas
                tamano="grande"
                ariaLabel="Secciones del perfil"
                testid="pestanas-del-perfil"
                valor={mainTab}
                onCambiar={setMainTab}
                opciones={[
                  { id: 'jobs' as const, texto: t('profile.jobsTab', 'Trabajos'), icono: <Briefcase className="w-4 h-4" /> },
                  { id: 'posts' as const, texto: t('profile.publicationsTab', 'Publicaciones'), icono: <FileText className="w-4 h-4" /> },
                  // Etiquetado es público (pedido del dueño, 2026-12-02): lo ve cualquiera en cualquier perfil.
                  { id: 'etiquetado' as const, texto: 'Etiquetado', icono: <Tag className="w-4 h-4" /> },
                ]}
              />

              {mainTab === 'etiquetado' && user?.id && <EtiquetadoEnElPerfil userId={String(user.id)} nombre={user.name} esPropio={isOwnProfile()} token={token} />}

              {/* Trabajos: los que hizo como profesional y los que publicó como cliente */}
              {mainTab === 'jobs' && (
                <Pestanas
                  ariaLabel="Tipo de trabajos"
                  testid="pestanas-de-trabajos"
                  valor={jobsView}
                  onCambiar={setJobsView}
                  opciones={[
                    { id: 'trabajados' as const, texto: 'Trabajados' },
                    { id: 'publicados' as const, texto: 'Publicados' },
                  ]}
                />
              )}

              {mainTab === 'jobs' && jobsView === 'publicados' && user?.id && (
                <TrabajosPublicados userId={String(user.id)} esPropio={isOwnProfile()} token={token} />
              )}

              {/* Completed Jobs Section */}
              {mainTab === 'jobs' && jobsView === 'trabajados' && (
              <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                {/* Header */}
                <div className="p-6 border-b border-slate-200 dark:border-slate-700">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      {selectedCategory && (
                        <button
                          onClick={() => {
                            setSelectedCategory(null);
                            fetchCompletedJobs(user?.id, null);
                          }}
                          className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                        >
                          <ArrowLeft className="w-5 h-5 text-slate-600 dark:text-slate-400" />
                        </button>
                      )}
                      <div>
                        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                          {selectedCategory
                            ? completedByCategory.find(c => c.id === selectedCategory)?.label || t('jobs.title')
                            : t('profile.completedWork')}
                        </h2>
                        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                          {selectedCategory
                            ? `${t('profile.showingJobsFrom', 'Showing jobs from')} ${(() => { const cat = getCategoryById(selectedCategory!); const apiCat = completedByCategory.find(c => c.id === selectedCategory); return cat ? t(cat.labelKey, cat.label) : apiCat?.label || ''; })()}`
                            : `${completedJobs.length} ${completedJobs.length === 1 ? 'trabajo realizado y publicado' : 'trabajos realizados y publicados'}`}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Completed Jobs List */}
                <div className="p-6">
                  {/* Lo que todavía no compartió se administra en «Mis trabajos» → Realizados. */}
                  {isOwnProfile() && (
                    <p className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600 dark:text-slate-400" data-testid="enlace-a-realizados">
                      Acá se ven los que publicaste y los que publicó quien te contrató etiquetándote.
                      <Link to="/my-jobs?tab=realizados" className="font-semibold text-sky-700 hover:underline dark:text-sky-300">Ver los no publicados en Mis trabajos →</Link>
                      <InfoIcono ayuda="Publicaciones del perfil" />
                    </p>
                  )}
                  {completedJobsLoading ? (
                    <div className="text-center py-12">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-500 mx-auto"></div>
                      <p className="mt-4 text-slate-600 dark:text-slate-400">{t('common.loading')}</p>
                    </div>
                  ) : completedJobs.length === 0 ? (
                    <div className="text-center py-12">
                      <Briefcase className="w-16 h-16 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">
                        {selectedCategory
                          ? `${t('profile.exploring', 'Exploring')} ${completedByCategory.find(c => c.id === selectedCategory)?.label || t('profile.thisCategory', 'this category')}...`
                          : isOwnProfile()
                            ? t('profile.portfolioWaiting', 'Your portfolio is waiting!')
                            : t('profile.beginningOfStory', 'The beginning of a great story')}
                      </h3>
                      <p className="text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                        {selectedCategory
                          ? t('profile.noCategoryJobs', 'No completed jobs in this category yet. But there will be soon!')
                          : isOwnProfile()
                            ? t('profile.portfolioWaitingDesc', 'Complete your first job and start building your reputation. Every project is an opportunity to shine.')
                            : t('profile.readyToShowTalent', 'This professional is ready to showcase their talent. You could be the first to hire them!')}
                      </p>
                      {isOwnProfile() && !selectedCategory && (
                        <div className="flex flex-wrap gap-3 mt-4 justify-center">
                          {/* Explorar trabajos para postularse: para todas las cuentas */}
                          {(
                            <Link
                              to="/#trabajos-disponibles"
                              className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white rounded-lg font-medium transition-all shadow-sm"
                            >
                              <Briefcase className="w-4 h-4" />
                              {t('profile.exploreJobs', 'Explore available jobs')}
                            </Link>
                          )}
                          {/* Publicar un trabajo: para todas las cuentas */}
                          {(
                            <Link
                              to="/contracts/create"
                              className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white rounded-lg font-medium transition-all shadow-sm"
                            >
                              <Plus className="w-4 h-4" />
                              {t('profile.publishJob', 'Publicar trabajo')}
                            </Link>
                          )}
                          <Link
                            to="/my-jobs"
                            className="inline-flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-medium transition-all shadow-sm"
                          >
                            <FileText className="w-4 h-4" />
                            {t('profile.viewMyPublications', 'Mis Publicaciones')}
                          </Link>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {completedJobs.map((contract) => (
                        <Link
                          key={contract.id}
                          to={contract.publicacionId ? `/posts/${contract.publicacionId}` : `/jobs/${contract.job?.id}`}
                          data-testid="trabajo-realizado"
                          className="block p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-sky-300 dark:hover:border-sky-600 hover:bg-slate-50 dark:hover:bg-slate-700/40 transition-colors cursor-pointer"
                        >
                          <div className="flex gap-4">
                            {/* Job Image */}
                            {contract.job?.image && (
                              <div className="flex-shrink-0">
                                <img
                                  src={getImageUrl(contract.job.image)}
                                  alt={contract.job.title}
                                  className="w-24 h-24 object-cover rounded-lg"
                                  // Si el archivo no carga (se borró del servidor, ruta rota) no se deja el cuadro roto con el texto alternativo: se muestra el ícono de la categoría.
                                  onError={(ev) => {
                                    ev.currentTarget.style.display = 'none';
                                    ev.currentTarget.nextElementSibling?.classList.remove('hidden');
                                  }}
                                />
                                <div
                                  className="hidden w-24 h-24 rounded-lg bg-slate-100 dark:bg-slate-700 items-center justify-center text-4xl [&:not(.hidden)]:flex"
                                  aria-hidden="true"
                                >
                                  {contract.job?.categoryIcon || '📋'}
                                </div>
                              </div>
                            )}

                            {/* Job Info */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <h3 className="font-semibold text-slate-900 dark:text-white text-lg">
                                    {contract.job?.title || t('profile.completedJob', 'Completed job')}
                                  </h3>
                                  <div className="flex items-center gap-2 mt-1">
                                    <span className="text-lg">{contract.job?.categoryIcon || '📋'}</span>
                                    <span className="text-sm text-slate-600 dark:text-slate-400">
                                      {contract.job?.categoryLabel || contract.job?.category}
                                    </span>
                                  </div>
                                </div>
                                {contract.review && (
                                  <div className="flex items-center gap-1 bg-amber-50 dark:bg-amber-900/20 px-2 py-1 rounded-lg">
                                    <Star className="w-4 h-4 text-amber-500 fill-current" />
                                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                                      {contract.review.rating?.toFixed(1)}
                                    </span>
                                  </div>
                                )}
                              </div>

                              {/* Client Info */}
                              {contract.client && (
                                <div className="flex items-center gap-2 mt-3">
                                  <img
                                    src={getImageUrl(contract.client.avatar)}
                                    alt={contract.client.name}
                                    className="w-6 h-6 rounded-full"
                                  />
                                  <span className="text-sm text-slate-600 dark:text-slate-400">
                                    {t('profile.client', 'Client')}: {contract.client.name}
                                  </span>
                                </div>
                              )}

                              {/* Review Comment */}
                              {contract.review?.comment && (
                                <div className="mt-3 p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg">
                                  <div className="flex items-start gap-2">
                                    <Quote className="w-4 h-4 text-slate-400 flex-shrink-0 mt-0.5" />
                                    <p className="text-sm text-slate-600 dark:text-slate-400 italic line-clamp-2">
                                      "{contract.review.comment}"
                                    </p>
                                  </div>
                                </div>
                              )}

                              {/* Footer */}
                              <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100 dark:border-slate-700">
                                <div className="flex items-center gap-4 text-sm text-slate-500 dark:text-slate-400">
                                  <span className="flex items-center gap-1">
                                    <Calendar className="w-4 h-4" />
                                    {new Date(contract.completedAt).toLocaleDateString('es-AR', {
                                      year: 'numeric',
                                      month: 'short',
                                    })}
                                  </span>
                                  <span className="font-semibold text-green-600 dark:text-green-400">
                                    ${contract.price?.toLocaleString('es-AR')}
                                  </span>
                                </div>
                                <span className="text-sm text-sky-600 dark:text-sky-400 flex items-center gap-1">
                                  {t('profile.viewJob', 'View job')}
                                  <ExternalLink className="w-3 h-3" />
                                </span>
                              </div>
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* Posts Section */}
              {mainTab === 'posts' && (
              <>
              <Pestanas
                ariaLabel="Tipo de publicaciones"
                testid="pestanas-de-publicaciones"
                valor={viewMode}
                onCambiar={setViewMode}
                opciones={[
                  { id: 'posts' as const, texto: t('profile.postsTab', 'Posts') },
                  { id: 'articles' as const, texto: t('profile.articles', 'Artículos') },
                ]}
              />
              <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                {/* Header */}
                <div className="p-6 border-b border-slate-200 dark:border-slate-700">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                        {viewMode === 'articles' ? 'Artículos' : t('profile.posts', 'Posts')} <InfoIcono ayuda={viewMode === 'articles' ? 'Artículos' : 'Publicaciones del perfil'} className="ml-1" />
                      </h2>
                      <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                        {posts.length} {t('profile.publicationsCount', 'publications')}
                      </p>
                    </div>
                  </div>
                  {/* Create buttons - only on own profile */}
                  {isOwnProfile() && (
                    <div className="flex gap-2 mt-4">
                      <button
                        onClick={() => {
                          setCreatePostType('post');
                          setShowCreatePost(true);
                        }}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg font-medium transition-colors text-sm"
                      >
                        <Plus className="w-4 h-4" />
                        {t('profile.createPost', 'Create Post')}
                      </button>
                      <button
                        onClick={() => {
                          setCreatePostType('article');
                          setShowCreatePost(true);
                        }}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 text-white rounded-lg font-medium transition-colors text-sm"
                      >
                        <Plus className="w-4 h-4" />
                        {t('profile.writeArticle', 'Write Article')}
                      </button>
                    </div>
                  )}
                </div>

                {/* Posts List */}
                <div className="p-6">
                  {postsLoading ? (
                    <div className="text-center py-12">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-500 mx-auto"></div>
                      <p className="mt-4 text-slate-600 dark:text-slate-400">{t('common.loading')}</p>
                    </div>
                  ) : posts.length === 0 ? (
                    <div className="text-center py-12">
                      <FileText className="w-16 h-16 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">
                        {isOwnProfile()
                          ? viewMode === 'articles'
                            ? '¡Compartí tu conocimiento!'
                            : '¡Tu voz importa!'
                          : viewMode === 'articles'
                            ? 'Próximamente...'
                            : t('profile.noPostsYet', 'No posts yet')}
                      </h3>
                      <p className="text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                        {isOwnProfile()
                          ? viewMode === 'articles'
                            ? 'Escribí tu primer artículo y posicionáte como experto en tu área. Los clientes valoran a los profesionales que comparten su experiencia.'
                            : 'Contá qué estás haciendo, compartí tu día a día y conectá con la comunidad. ¡Tu contenido puede inspirar a otros!'
                          : viewMode === 'articles'
                            ? t('profile.noArticlesYet', 'This professional hasn\'t written articles yet, but surely has a lot to share.')
                            : 'Cuando comparta algo, lo vas a ver acá.'}
                      </p>
                      {isOwnProfile() && (
                        <button
                          onClick={() => {
                            setCreatePostType(viewMode === 'articles' ? 'article' : 'post');
                            setShowCreatePost(true);
                          }}
                          className="mt-4 px-4 py-2 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white rounded-lg font-medium transition-all shadow-sm inline-flex items-center gap-2"
                        >
                          <Plus className="w-4 h-4" />
                          {viewMode === 'articles' ? t('profile.writeFirstArticle', 'Write my first article') : t('profile.createFirstPost', 'Create my first post')}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {posts.map((post) => (
                        <div key={post.id} className="relative" data-testid="publicacion-del-perfil">
                        {isOwnProfile() && (
                          <div className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-full bg-white/90 p-0.5 shadow-sm dark:bg-slate-800/90" data-testid="editar-o-eliminar">
                            {/* La publicación de un trabajo no se edita (sería modificar el trabajo): solo se quita del muro. */}
                            {!(post as any).linkedContract && (
                              <button type="button" onClick={() => navigate(`/posts/${post.id}?editar=1`)} className="rounded-full p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700" title="Editar la publicación" aria-label="Editar la publicación" data-testid="editar-desde-la-tarjeta">
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                            <button type="button" onClick={() => { setErrorAlBorrarPost(null); setPostABorrar({ id: String(post.id), title: post.title }); }} className="rounded-full p-2 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20" title="Eliminar la publicación" aria-label="Eliminar la publicación" data-testid="eliminar-desde-la-tarjeta">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                        <Link
                          to={`/posts/${post.id}`}
                          className="block p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-sky-300 dark:hover:border-sky-600 transition-colors"
                        >
                          <div className="flex gap-4">
                            {/* Post Image */}
                            {post.gallery?.[0]?.url && (
                              <div className="flex-shrink-0">
                                <img
                                  src={getImageUrl(post.gallery[0].url)}
                                  alt={post.title || 'Post'}
                                  className="w-24 h-24 object-cover rounded-lg bg-slate-100 dark:bg-slate-700"
                                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                                />
                              </div>
                            )}

                            {/* Post Content */}
                            <div className="flex-1 min-w-0">
                              {post.title && (
                                <h3 className="font-semibold text-slate-900 dark:text-white text-lg mb-2">
                                  {post.title}
                                </h3>
                              )}
                              <p className="text-slate-600 dark:text-slate-400 text-sm line-clamp-3" dangerouslySetInnerHTML={{ __html: post.description?.replace(/<[^>]+>/g, ' ').substring(0, 200) || '' }} />

                              {/* Footer */}
                              <div className="flex items-center gap-4 text-sm text-slate-500 dark:text-slate-400 mt-3 pt-3 border-t border-slate-100 dark:border-slate-700">
                                <span className="flex items-center gap-1">
                                  <Heart className="w-4 h-4" />
                                  {post.likesCount || 0}
                                </span>
                                <span className="flex items-center gap-1">
                                  <MessageCircle className="w-4 h-4" />
                                  {post.commentsCount || 0}
                                </span>
                                <span>
                                  {new Date(post.createdAt).toLocaleDateString('es-AR', {
                                    year: 'numeric',
                                    month: 'short',
                                    day: 'numeric',
                                  })}
                                </span>
                              </div>
                            </div>
                          </div>
                        </Link>
                        {/* El trabajo de la publicación se abre desde acá (fuera del enlace de la tarjeta: un enlace no va dentro de otro); sus fotos del pedido, en la publicación */}
                        <TrabajoDeLaPublicacion trabajo={(post as any).trabajoRealizado} soloEnlace conPadding={false} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <ConfirmModal
                open={!!postABorrar}
                tone="danger"
                loading={borrandoPost}
                title="Eliminar la publicación"
                confirmLabel="Eliminar"
                message={
                  <>
                    <p>¿Querés eliminar <strong>{postABorrar?.title}</strong>? Se borra de tu perfil y no se puede deshacer. Tu portafolio y el trabajo no se tocan.</p>
                    {errorAlBorrarPost && <p role="alert" className="mt-2 text-red-400">{errorAlBorrarPost}</p>}
                  </>
                }
                onConfirm={borrarPost}
                onClose={() => setPostABorrar(null)}
              />
              </>
              )}

            </div>
          </div>
        </div>

        {/* Create Post Modal */}
        {showCreatePost && (
          <CreatePost
            initialType={createPostType}
            onClose={() => setShowCreatePost(false)}
            onSuccess={() => {
              setShowCreatePost(false);
              fetchPosts();
            }}
          />
        )}

        {/* Report Profile Modal */}
        {showReportModal && user && (
          <ReportProfileModal
            userId={user.id || user.id || ''}
            userName={user.name}
            onClose={() => setShowReportModal(false)}
            onSuccess={() => {
              setNotice({ text: t('profile.reportSent', 'Denuncia enviada exitosamente. El equipo de soporte la revisará.'), tone: 'success' });
              setShowReportModal(false);
            }}
          />
        )}

        {/* Share Profile Modal */}
        <ShareProfileModal
          open={showShareModal}
          searchQuery={shareSearchQuery}
          onSearchQueryChange={setShareSearchQuery}
          results={shareSearchResults}
          loading={shareSearchLoading}
          sending={shareSending}
          onSelectUser={shareProfileToUser}
          profileUser={user}
          profileUrl={getProfileUrl()}
          onClose={() => {
            setShowShareModal(false);
            setShareSearchQuery('');
            setShareSearchResults([]);
          }}
        />

        {/* Image editor (rotate / crop / zoom) for avatar & cover */}
        {imageEditor && (
          <ImageEditorModal
            imageSrc={imageEditor.src}
            aspect={imageEditor.kind === 'avatar' ? 1 : 3}
            cropShape={imageEditor.kind === 'avatar' ? 'round' : 'rect'}
            title={imageEditor.kind === 'avatar' ? 'Editar foto de perfil' : 'Editar portada'}
            onCancel={closeEditor}
            onConfirm={handleEditorConfirm}
          />
        )}

        {/* Click outside to close share menu */}
        {showShareMenu && (
          <div
            className="fixed inset-0 z-40"
            onClick={() => setShowShareMenu(false)}
          />
        )}

        {/* Reviews Modal */}
        {showReviewsModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[80vh] overflow-hidden">
              {/* Header */}
              <div className="flex items-center justify-between p-6 border-b border-slate-200 dark:border-slate-700">
                <div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                    {t('profile.reviewsOf', 'Reviews of')} {user?.name}
                  </h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {userReviews.length} {t('profile.clientOpinions', 'client reviews')}
                  </p>
                </div>
                <button
                  onClick={() => setShowReviewsModal(false)}
                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                >
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>

              {/* Reviews List */}
              <div className="overflow-y-auto max-h-[60vh] p-6">
                {reviewsLoading ? (
                  <div className="flex justify-center py-12">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-500"></div>
                  </div>
                ) : userReviews.length === 0 ? (
                  <div className="text-center py-12">
                    <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-900/20 mx-auto mb-4 flex items-center justify-center">
                      <Star className="w-8 h-8 text-amber-500" />
                    </div>
                    <h4 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">
                      {isOwnProfile()
                        ? '¡Tu primera reseña está por llegar!'
                        : t('profile.firstReviewsComing', 'First reviews are on the way')}
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
                      {isOwnProfile()
                        ? 'Cada trabajo completado es una oportunidad para recibir una reseña. ¡Seguí trabajando y las estrellas vendrán solas!'
                        : 'Cuando este profesional complete trabajos, acá vas a encontrar las opiniones de sus clientes.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {userReviews.map((review) => (
                      <div
                        key={review.id}
                        className="p-4 bg-slate-50 dark:bg-slate-700/50 rounded-xl"
                      >
                        {/* Review Header */}
                        <div className="flex items-start justify-between gap-4 mb-3">
                          <div className="flex items-center gap-3">
                            <img
                              src={getImageUrl(review.reviewer?.avatar)}
                              alt={review.reviewer?.name}
                              className="w-10 h-10 rounded-full object-cover"
                            />
                            <div>
                              {review.reviewer?.id ? (
                                <Link
                                  to={`/profile/${review.reviewer.id}`}
                                  className="font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                                >
                                  {review.reviewer?.name || t('common.user', 'User')}
                                </Link>
                              ) : (
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  {review.reviewer?.name || t('common.user', 'User')}
                                </p>
                              )}
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {new Date(review.createdAt).toLocaleDateString('es-AR', {
                                  year: 'numeric',
                                  month: 'long',
                                  day: 'numeric',
                                })}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 bg-amber-50 dark:bg-amber-900/20 px-3 py-1.5 rounded-lg">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <Star
                                key={star}
                                className={`w-4 h-4 ${
                                  star <= (review.rating || 0)
                                    ? 'text-amber-500 fill-current'
                                    : 'text-slate-300 dark:text-slate-600'
                                }`}
                              />
                            ))}
                          </div>
                        </div>

                        {/* Una reseña buena propia se puede compartir (solo la puntuación y el enlace al perfil). */}
                        {isOwnProfile() && Number(review.rating) >= 4 && <CompartirResena puntuacion={Number(review.rating)} userId={String(user.id)} />}

                        {/* Individual Ratings */}
                        {(review.communication || review.professionalism || review.quality || review.timeliness) && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                            {review.communication && (
                              <div className="text-center p-2 bg-white dark:bg-slate-800 rounded-lg">
                                <p className="text-xs text-slate-500 dark:text-slate-400">{t('profile.communication', 'Communication')}</p>
                                <p className="font-semibold text-slate-900 dark:text-white">{review.communication}</p>
                              </div>
                            )}
                            {review.professionalism && (
                              <div className="text-center p-2 bg-white dark:bg-slate-800 rounded-lg">
                                <p className="text-xs text-slate-500 dark:text-slate-400">{t('profile.professionalism', 'Professionalism')}</p>
                                <p className="font-semibold text-slate-900 dark:text-white">{review.professionalism}</p>
                              </div>
                            )}
                            {review.quality && (
                              <div className="text-center p-2 bg-white dark:bg-slate-800 rounded-lg">
                                <p className="text-xs text-slate-500 dark:text-slate-400">{t('profile.quality', 'Quality')}</p>
                                <p className="font-semibold text-slate-900 dark:text-white">{review.quality}</p>
                              </div>
                            )}
                            {review.timeliness && (
                              <div className="text-center p-2 bg-white dark:bg-slate-800 rounded-lg">
                                <p className="text-xs text-slate-500 dark:text-slate-400">{t('profile.punctuality', 'Punctuality')}</p>
                                <p className="font-semibold text-slate-900 dark:text-white">{review.timeliness}</p>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Review Comment */}
                        {review.comment && (
                          <div className="flex items-start gap-2">
                            <Quote className="w-4 h-4 text-slate-400 flex-shrink-0 mt-1" />
                            <p className="text-slate-700 dark:text-slate-300 italic">
                              "{review.comment}"
                            </p>
                          </div>
                        )}

                        {/* Response from reviewed user */}
                        {review.response && (
                          <div className="mt-3 ml-6 p-3 bg-sky-50 dark:bg-sky-900/20 rounded-lg border-l-4 border-sky-500">
                            <p className="text-xs font-semibold text-sky-700 dark:text-sky-400 mb-1">
                              {t('profile.responseFrom', 'Response from')} {user?.name}:
                            </p>
                            <p className="text-sm text-slate-700 dark:text-slate-300">
                              {review.response}
                            </p>
                          </div>
                        )}

                        <AccionesDeResena
                          resena={review}
                          soyLaPersonaResenada={isOwnProfile()}
                          miId={currentUser?.id}
                          token={token}
                          onRespondida={(respuesta) => setUserReviews((lista) => lista.map((r) => (r.id === review.id ? { ...r, response: respuesta } : r)))}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={!!notice}
        tone={notice?.tone || 'danger'}
        title={t(notice?.tone === 'success' ? 'common.important' : 'common.attention', notice?.tone === 'success' ? 'Listo' : 'Atención')}
        message={notice?.text || ''}
        confirmLabel={t('common.accept', 'Aceptar')}
        hideCancel
        onConfirm={() => setNotice(null)}
        onClose={() => setNotice(null)}
      />

      {viewer}
    </>
  );
}
