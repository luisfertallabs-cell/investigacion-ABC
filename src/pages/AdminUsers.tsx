import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/auth'
import { fmtDate, initials } from '../lib/format'
import { loadAdminUsers, loadAdminUserDetail, mins, usd, type AdminOverview, type AdminUser, type AdminUserDetail } from '../lib/admin'
import { Empty, Modal, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

type SortKey = 'name' | 'study' | 'cost' | 'activity'

/** Panel del dueño: usuarios, cuánto estudian, cuánto cuesta la IA y "ver como ellos". */
export default function AdminUsers() {
  const { specialtyName } = useAuth()
  const toast = useToast()
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [sort, setSort] = useState<SortKey>('activity')
  const [view, setView] = useState<string | null>(null)

  useEffect(() => {
    loadAdminUsers().then(({ users, overview }) => { setUsers(users); setOverview(overview) })
      .catch((e: Error) => { toast(e.message); setUsers([]) })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const sorted = useMemo(() => {
    const list = [...(users ?? [])]
    const key = (u: AdminUser) => sort === 'name' ? 0 : sort === 'study' ? -u.study_min_total : sort === 'cost' ? -u.ai_cost_total : 0
    if (sort === 'name') return list.sort((a, b) => a.full_name.localeCompare(b.full_name))
    if (sort === 'activity') return list.sort((a, b) => (b.last_activity ?? '').localeCompare(a.last_activity ?? ''))
    return list.sort((a, b) => key(a) - key(b))
  }, [users, sort])

  const maxCost = Math.max(1, ...(overview?.cost_by_day ?? []).map((d) => d.cost))

  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">Administración</div><h1>Usuarios</h1></div>
      </div>

      {!overview ? <Skeleton n={1} h={110} /> : (
        <div className="grid four stagger" style={{ marginBottom: 18 }}>
          <div className="card stat"><span>Usuarios</span><b>{overview.users}</b><span>{overview.active_7d} activos esta semana</span></div>
          <div className="card stat"><span>Estudio esta semana</span><b>{mins(overview.study_min_7d)}</b><span>{mins(overview.study_min_total)} en total</span></div>
          <div className="card stat"><span>Costo IA, 30 días</span><b>{usd(overview.ai_cost_30d)}</b><span>{overview.ai_calls_30d} llamadas</span></div>
          <div className="card stat"><span>Costo IA total</span><b>{usd(overview.ai_cost_total)}</b><span>{overview.ai_calls_total} llamadas</span></div>
        </div>
      )}

      {overview && overview.cost_by_day.length > 0 && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div className="eyebrow">Costo de IA por día, últimos 30</div>
          <div className="cost-bars">
            {overview.cost_by_day.map((d) => (
              <div key={d.day} className="cost-bar" title={`${fmtDate(d.day)}: ${usd(d.cost)}, ${d.calls} llamadas`}>
                <span style={{ height: `${Math.max(3, (d.cost / maxCost) * 100)}%` }} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
        <span className="small muted">Ordenar por</span>
        {([['activity', 'Actividad'], ['study', 'Estudio'], ['cost', 'Costo'], ['name', 'Nombre']] as [SortKey, string][]).map(([k, l]) => (
          <button key={k} className={`pill${sort === k ? ' on' : ''}`} onClick={() => setSort(k)}>{l}</button>
        ))}
      </div>

      {!users ? <Skeleton n={5} h={56} /> : users.length === 0 ? (
        <Empty icon="users">No hay usuarios todavía, o tu cuenta no tiene permiso de administración.</Empty>
      ) : (
        <div className="admin-table card">
          <table>
            <thead>
              <tr>
                <th>Usuario</th><th>Residencia</th><th>Última conexión</th>
                <th className="num">Estudio 7 d</th><th className="num">Tarjetas</th>
                <th className="num">IA 30 d</th><th className="num">Costo 30 d</th><th></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((u) => (
                <tr key={u.id} onClick={() => setView(u.id)}>
                  <td>
                    <div className="admin-user">
                      <span className="avatar sm">{initials(u.full_name)}</span>
                      <div>
                        <strong>{u.full_name}{u.role !== 'residente' && <span className={`role-tag ${u.role}`}>{u.role === 'admin' ? 'Admin' : 'Coordinación'}</span>}</strong>
                        <small className="muted">{u.email}</small>
                      </div>
                    </div>
                  </td>
                  <td className="small">{u.residency_year ? `R${u.residency_year}` : ''} {specialtyName(u.subspecialty_id) || specialtyName(u.specialty_id)}</td>
                  <td className="small">{u.last_seen ? fmtDate(u.last_seen, { day: 'numeric', month: 'short' }) : 'Nunca'}</td>
                  <td className="num">{mins(u.study_min_7d)}</td>
                  <td className="num">{u.cards}</td>
                  <td className="num">{u.ai_calls_30d}</td>
                  <td className="num">{usd(u.ai_cost_30d)}</td>
                  <td className="num"><button className="btn quiet sm" onClick={(e) => { e.stopPropagation(); setView(u.id) }}><Icon name="user" />Ver como</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="tiny muted" style={{ marginTop: 10 }}>El costo se calcula con los tokens reales de cada llamada a la IA a partir de ahora; las llamadas anteriores a esta actualización aparecen sin costo.</p>

      {view && <UserView id={view} onClose={() => setView(null)} />}
    </>
  )
}

function UserView({ id, onClose }: { id: string; onClose: () => void }) {
  const { specialtyName } = useAuth()
  const toast = useToast()
  const [d, setD] = useState<AdminUserDetail | null>(null)

  useEffect(() => {
    loadAdminUserDetail(id).then(setD).catch((e: Error) => { toast(e.message); onClose() })
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const maxMin = Math.max(1, ...(d?.study.by_day ?? []).map((x) => x.min))

  return (
    <Modal title={d ? `Vista de ${d.profile.full_name}` : 'Cargando'} wide onClose={onClose}>
      {!d ? <Skeleton n={2} h={80} /> : (
        <div className="stack" style={{ gap: 16 }}>
          <div className="row" style={{ gap: 12, alignItems: 'center' }}>
            <span className="avatar">{initials(d.profile.full_name)}</span>
            <div>
              <strong>{d.profile.full_name}</strong>
              <div className="small muted">{d.profile.email}{d.profile.residency_year ? `, R${d.profile.residency_year}` : ''} {specialtyName(d.profile.subspecialty_id) || specialtyName(d.profile.specialty_id)}</div>
              <div className="tiny muted">Se unió {fmtDate(d.profile.created_at)}, última conexión {d.profile.last_seen ? fmtDate(d.profile.last_seen) : 'nunca'}</div>
            </div>
          </div>

          <div className="grid four">
            <div className="card stat sm"><span>Estudio 7 d</span><b>{mins(d.study.min_7d)}</b><span>{mins(d.study.min_total)} total</span></div>
            <div className="card stat sm"><span>Tarjetas</span><b>{d.cards.total}</b><span>{d.cards.due} por repasar</span></div>
            <div className="card stat sm"><span>Repasos 7 d</span><b>{d.cards.reviews_7d}</b><span>{d.cards.reviews_total} total</span></div>
            <div className="card stat sm"><span>Costo IA 30 d</span><b>{usd(d.ai.cost_30d)}</b><span>{d.ai.calls_30d} llamadas</span></div>
          </div>

          {d.study.by_day.length > 0 && (
            <div>
              <div className="eyebrow">Minutos de estudio, últimos 14 días</div>
              <div className="cost-bars">
                {d.study.by_day.map((x) => (
                  <div key={x.day} className="cost-bar" title={`${fmtDate(x.day)}: ${mins(x.min)}`}><span style={{ height: `${Math.max(3, (x.min / maxMin) * 100)}%` }} /></div>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="eyebrow">Planes de estudio</div>
            {d.plans.length === 0 ? <p className="tiny muted">Sin planes.</p> : (
              <div className="stack" style={{ gap: 6 }}>
                {d.plans.map((p) => (
                  <div key={p.id} className="admin-plan">
                    <strong className="small">{p.title}</strong>
                    <span className="tiny muted">{p.mastered} de {p.topics} temas dominados</span>
                    <div className="bar"><span style={{ width: `${p.topics ? (p.mastered / p.topics) * 100 : 0}%` }} /></div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="eyebrow">Uso de IA por función</div>
            {d.ai.by_fn.length === 0 ? <p className="tiny muted">Sin uso de IA.</p> : (
              <table className="mini-table">
                <tbody>
                  {d.ai.by_fn.map((f) => (
                    <tr key={f.fn}><td className="small">{f.fn}</td><td className="num small">{f.calls} llamadas</td><td className="num small">{usd(f.cost)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="small muted">Investigación: {d.projects} proyectos. Agenda: {d.agenda_open} pendientes abiertos.</div>
        </div>
      )}
    </Modal>
  )
}
