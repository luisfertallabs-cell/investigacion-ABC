import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import Layout from './components/Layout'
import Login from './pages/Login'
import Register from './pages/Register'
import Recover from './pages/Recover'
import UpdatePassword from './pages/UpdatePassword'
import Onboarding from './pages/Onboarding'
import Dashboard from './pages/Dashboard'
const Projects = lazy(() => import('./pages/Projects'))
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'))
const ProjectEditor = lazy(() => import('./pages/ProjectEditor'))
const Tasks = lazy(() => import('./pages/Tasks'))
const Congresses = lazy(() => import('./pages/Congresses'))
const Profile = lazy(() => import('./pages/Profile'))
const Team = lazy(() => import('./pages/Team'))
import Setup from './pages/Setup'
const Agenda = lazy(() => import('./pages/Agenda'))
const Advisor = lazy(() => import('./pages/Advisor'))
const ProjectWizard = lazy(() => import('./pages/ProjectWizard'))
const FollowUp = lazy(() => import('./pages/FollowUp'))
const StudyHome = lazy(() => import('./pages/study/StudyHome'))
const PlanView = lazy(() => import('./pages/study/PlanView'))
const TopicView = lazy(() => import('./pages/study/TopicView'))
const Review = lazy(() => import('./pages/study/Review'))
const QuizView = lazy(() => import('./pages/study/QuizView'))
const Sources = lazy(() => import('./pages/study/Sources'))
const Systems = lazy(() => import('./pages/study/Systems'))
const References = lazy(() => import('./pages/References'))
const Documents = lazy(() => import('./pages/Documents'))
const Community = lazy(() => import('./pages/Community'))
const ProgramDetail = lazy(() => import('./pages/ProgramDetail'))
const Messages = lazy(() => import('./pages/Messages'))
const Notices = lazy(() => import('./pages/Notices'))
const DocEditor = lazy(() => import('./pages/DocEditor'))
const Trash = lazy(() => import('./pages/Trash'))
const Portfolio = lazy(() => import('./pages/Portfolio'))
const ResearchPanel = lazy(() => import('./pages/ResearchPanel'))
const Readings = lazy(() => import('./pages/Readings'))
const ReadingView = lazy(() => import('./pages/ReadingView'))
const ExamView = lazy(() => import('./pages/ExamView'))
const AdminUsers = lazy(() => import('./pages/AdminUsers'))
import { PresenceProvider } from './lib/presence'
import { AssistantProvider } from './lib/assistant'
import { NotificationsProvider } from './lib/notifications'
import { StudyTimerProvider } from './lib/studyTime'
import Badger from './components/Badger'

export default function App() {
  const { session, profile, loading, dbReady, recovering, isCoordinator, isAdmin } = useAuth()
  const location = useLocation()

  if (!isConfigured) return <Setup />
  if (!dbReady) return <Setup database />
  if (loading) return <div className="splash"><Badger size={112} /></div>
  if (recovering) return <UpdatePassword />

  if (!session) {
    return (
      <Routes>
        <Route path="/entrar" element={<Login />} />
        <Route path="/registro" element={<Register />} />
        <Route path="/recuperar" element={<Recover />} />
        <Route path="*" element={<Navigate to="/entrar" replace state={{ from: location.pathname }} />} />
      </Routes>
    )
  }

  if (!profile) return <div className="splash"><Badger size={112} /></div>
  if (!profile.full_name || !profile.specialty_id || !profile.birth_date || !profile.gender) return <Onboarding />

  return (
    <PresenceProvider uid={profile.id}>
    <NotificationsProvider uid={profile.id}>
    <AssistantProvider>
    <StudyTimerProvider uid={profile.id} goal={profile.daily_goal_minutes}>
    <Layout>
      <Suspense fallback={<div className="skeleton" style={{ height: 120 }} />}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/proyectos" element={<Projects />} />
        <Route path="/proyectos/nuevo" element={<ProjectWizard />} />
        <Route path="/seguimiento" element={<FollowUp />} />
        <Route path="/proyectos/:id" element={<ProjectDetail />} />
        <Route path="/proyectos/:id/editar" element={<ProjectEditor />} />
        <Route path="/agenda" element={<Agenda />} />
        {/* Pacientes queda fuera por ahora: será otro pilar. Los datos se conservan. */}
        <Route path="/pacientes/*" element={<Navigate to="/" replace />} />
        <Route path="/asesor" element={<Advisor />} />
        <Route path="/tareas" element={<Tasks />} />
        <Route path="/congresos" element={<Congresses />} />
        <Route path="/perfil" element={<Profile />} />
        <Route path="/equipo" element={isCoordinator ? <Team /> : <Navigate to="/" />} />
        <Route path="/admin" element={isAdmin ? <AdminUsers /> : <Navigate to="/" />} />
        <Route path="/estudio" element={<StudyHome />} />
        <Route path="/estudio/plan/:id" element={<PlanView />} />
        <Route path="/estudio/tema/:id" element={<TopicView />} />
        <Route path="/estudio/repaso" element={<Review />} />
        <Route path="/estudio/evaluacion/:id" element={<QuizView />} />
        <Route path="/estudio/fuentes" element={<Sources />} />
        <Route path="/estudio/sistemas" element={<Systems />} />
        <Route path="/referencias" element={<References />} />
        <Route path="/documentos" element={<Documents />} />
        <Route path="/documentos/:id" element={<DocEditor />} />
        <Route path="/avisos" element={<Notices />} />
        <Route path="/comunidad" element={<Community />} />
        <Route path="/comunidad/:id" element={<ProgramDetail />} />
        <Route path="/mensajes" element={<Messages />} />
        <Route path="/eliminados" element={<Trash />} />
        <Route path="/portafolio" element={<Portfolio />} />
        <Route path="/panel-investigacion" element={<ResearchPanel />} />
        <Route path="/lecturas" element={<Readings />} />
        <Route path="/lecturas/:id" element={<ReadingView />} />
        <Route path="/examen/:id" element={<ExamView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </Layout>
    </StudyTimerProvider>
    </AssistantProvider>
    </NotificationsProvider>
    </PresenceProvider>
  )
}
