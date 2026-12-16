import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

/** Estado del asistente flotante: si está abierto, borrador inicial y tema de estudio abierto. */
interface AssistantState {
  open: boolean
  draft: string
  topicId: string | null
  topicTitle: string
  show: (draft?: string) => void
  hide: () => void
  setTopic: (id: string | null, title?: string) => void
}

const Ctx = createContext<AssistantState>({
  open: false, draft: '', topicId: null, topicTitle: '',
  show: () => {}, hide: () => {}, setTopic: () => {},
})

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [topic, setTopicState] = useState<{ id: string | null; title: string }>({ id: null, title: '' })
  return (
    <Ctx.Provider value={{
      open, draft, topicId: topic.id, topicTitle: topic.title,
      show: (d = '') => { setDraft(d); setOpen(true) },
      hide: () => setOpen(false),
      setTopic: (id, title = '') => setTopicState({ id, title }),
    }}>
      {children}
    </Ctx.Provider>
  )
}

export const useAssistant = () => useContext(Ctx)

/** Registra el tema de estudio abierto para que el asistente lo use como contexto. */
export function useAssistantTopic(id: string | null | undefined, title: string | undefined) {
  const { setTopic } = useAssistant()
  useEffect(() => {
    if (id) setTopic(id, title)
    return () => setTopic(null)
  }, [id, title]) // eslint-disable-line react-hooks/exhaustive-deps
}
