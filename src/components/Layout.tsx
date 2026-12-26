import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Icon } from './Icon'
import { TimerPill } from './study/Motivation'
import CreateSheet from './capture/CreateSheet'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { initials } from '../lib/format'
import { usePresence } from '../lib/presence'
import { useNotifications } from '../lib/notifications'
import { usePrograms } from '../lib/programs'
import AssistantDrawer from './AssistantDrawer'
import Badger, { type BadgerHandle } from './Badger'

type Space = 'estudio' | 'investigacion'
interface Item { to: string; icon: string; label: string; end?: boolean; count?: number }

const STUDY: Item[] = [
  { to: '/estudio', icon: 'book', label: 'Estudio', end: true },
  { to: '/estudio/repaso', icon: 'cards', label: 'Repaso' },
  { to: '/estudio/sistemas', icon: 'compass', label: 'Por sistemas' },
  { to: '/estudio/fuentes', icon: 'layers', label: 'Fuentes' },
]
const RESEARCH_PATHS = /^\/(proyectos|seguimiento|tareas|referencias|documentos|congresos|avisos|portafolio|panel-investigacion|lecturas)/

/** Estructura: barra lateral oscura con las dos ventanas (Estudio e Investigación) y lo general. */
export default function Layout({ children }: { children: ReactNode }) {
  const { profile, isCoordinator, isAdmin, specialtyName } = useAuth()
  const { unread } = usePresence()
  const { unread: notices } = useNotifications()
  const location = useLocation()
  const [invites, setInvites] = useState(0)
  const [creating, setCreating] = useState(false)
  const brand = useRef<BadgerHandle>(null)
  const { items: programs } = usePrograms(profile?.id)
  const oversees = isCoordinator || (programs ?? []).some((p) => p.my?.role === 'admin' && p.my.status === 'aceptado')
  const mobileBrand = useRef<BadgerHandle>(null)
  const path = location.pathname
  const current: Space | null = path.startsWith('/estudio') ? 'estudio' : RESEARCH_PATHS.test(path) ? 'investigacion' : null
  const [space, setSpace] = useState<Space>(() => (localStorage.getItem('ventana') as Space) || 'investigacion')

  useEffect(() => {
    if (current && current !== space) { setSpace(current); localStorage.setItem('ventana', current) }
  }, [current]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!profile) return
    supabase.from('project_members').select('*', { count: 'exact', head: true }).eq('user_id', profile.id).eq('status', 'invitado')
      .then(({ count }) => setInvites(count ?? 0))
  }, [profile, path])

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }) }, [path])

  const research: Item[] = [
    { to: '/proyectos', icon: 'folder', label: 'Proyectos', count: invites },
    { to: '/avisos', icon: 'bell', label: 'Avisos', count: notices },
    { to: '/seguimiento', icon: 'pulse', label: 'Seguimiento' },
    { to: '/tareas', icon: 'tasks', label: 'Tareas' },
    { to: '/lecturas', icon: 'book', label: 'Lecturas' },
    { to: '/referencias', icon: 'quote', label: 'Referencias' },
    { to: '/documentos', icon: 'doc', label: 'Documentos' },
    { to: '/congresos', icon: 'calendar', label: 'Congresos' },
    { to: '/portafolio', icon: 'star', label: 'Portafolio' },
    ...(oversees ? [{ to: '/panel-investigacion', icon: 'pulse', label: 'Panel' }] : []),
  ]
  const general: Item[] = [
    { to: '/', icon: 'home', label: 'Inicio', end: true },
    { to: '/agenda', icon: 'agenda', label: 'Agenda' },
    { to: '/comunidad', icon: 'users', label: 'Comunidad' },
    { to: '/mensajes', icon: 'message', label: 'Mensajes', count: unread },
    { to: '/asesor', icon: 'ask', label: 'Conversaciones' },
    ...(isCoordinator ? [{ to: '/equipo', icon: 'user', label: 'Equipo' }] : []),
    { to: '/eliminados', icon: 'trash', label: 'Eliminados' },
  ]
  const spaceItems = space === 'estudio' ? STUDY : research

  const link = (n: Item) => (
    <NavLink key={n.to} to={n.to} end={n.end}>
      <Icon name={n.icon} />
      {n.label}
      {!!n.count && <span className="count">{n.count}</span>}
    </NavLink>
  )

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link to="/" className="brand" aria-label="SARA, ir a Inicio" onClick={() => brand.current?.react()}>
          <Badger ref={brand} size={52} />
          <span>SARA<small>Sistema de Aprendizaje para Residentes del ABC</small></span>
        </Link>
        <div className="switch" role="tablist" aria-label="Ventana">
          <Link to="/estudio" className={space === 'estudio' ? 'on' : ''} role="tab" aria-selected={space === 'estudio'}><Icon name="book" />Estudio</Link>
          <Link to="/proyectos" className={space === 'investigacion' ? 'on' : ''} role="tab" aria-selected={space === 'investigacion'}><Icon name="folder" />Investigación</Link>
        </div>
        <button type="button" className="create-btn" onClick={() => setCreating(true)}><span className="fab-dot"><Icon name="plus" /></span>Crear</button>
        <nav className="nav">
          {isAdmin && (
            <>
              <div className="nav-label">Administración</div>
              <NavLink to="/admin"><Icon name="users" />Usuarios</NavLink>
            </>
          )}
          <div className="nav-label">{space === 'estudio' ? 'Estudio' : 'Investigación'}</div>
          {spaceItems.map(link)}
          <div className="nav-label">General</div>
          {general.map(link)}
        </nav>
        <div className="timer-slot"><TimerPill /></div>
        <NavLink to="/perfil" className="me">
          <span className="avatar">{initials(profile?.full_name ?? '')}</span>
          <div>
            <strong>{profile?.full_name}</strong>
            <small>{isCoordinator ? 'Coordinación' : specialtyName(profile?.subspecialty_id) || specialtyName(profile?.specialty_id)}</small>
          </div>
        </NavLink>
      </aside>

      <main className="main">
        <div className="mobile-top">
          <Link to="/" className="mobile-brand" aria-label="SARA, ir a Inicio" onClick={() => mobileBrand.current?.react()}><Badger ref={mobileBrand} size={42} />SARA</Link>
          <div className="row" style={{ gap: 2 }}>
            <TimerPill compact />
            <NavLink to="/avisos" className="icon-btn badge-host" aria-label="Avisos"><Icon name="bell" />{!!notices && <span className="count">{notices}</span>}</NavLink>
            <NavLink to="/asesor" className="icon-btn" aria-label="Conversaciones"><Icon name="ask" /></NavLink>
            {isCoordinator && <NavLink to="/equipo" className="icon-btn" aria-label="Equipo"><Icon name="user" /></NavLink>}
            <NavLink to="/perfil" className="mobile-me" aria-label="Perfil"><span className="avatar">{initials(profile?.full_name ?? '')}</span></NavLink>
          </div>
        </div>
        {current && (
          <nav className="section-chips" aria-label="Secciones">
            {(current === 'estudio' ? STUDY : research).map((n) => <NavLink key={n.to} to={n.to} end={n.end}>{n.label}{n.count ? ` ${n.count}` : ''}</NavLink>)}
          </nav>
        )}
        <div className="page" key={path}>{children}</div>
      </main>

      <nav className="tabbar">
        <NavLink to="/" end><Icon name="home" />Inicio</NavLink>
        <NavLink to="/agenda"><Icon name="agenda" />Agenda</NavLink>
        <button type="button" className="tab-create" onClick={() => setCreating(true)} aria-label="Crear"><span className="fab-dot"><Icon name="plus" /></span>Crear</button>
        <NavLink to="/estudio" className={() => (current === 'estudio' ? 'active' : '')}><Icon name="book" />Estudio</NavLink>
        <NavLink to="/proyectos" className={() => (current === 'investigacion' ? 'active' : '')}><Icon name="folder" />Investigación{!!invites && <span className="count">{invites}</span>}</NavLink>
        <NavLink to="/comunidad" className={() => (/^\/(comunidad|mensajes)/.test(path) ? 'active' : '')}><Icon name="users" />Comunidad{!!unread && <span className="count">{unread}</span>}</NavLink>
      </nav>
      <AssistantDrawer />
      {creating && <CreateSheet onClose={() => setCreating(false)} />}
    </div>
  )
}
