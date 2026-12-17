import { useEffect, useRef, useState, type FormEvent } from 'react'

const icons = {
  spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4 4" /></>,
  chat: <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.3-3A7.5 7.5 0 1 1 20 11.5Z" />,
  arrow: <path d="M12 19V5m-6 6 6-6 6 6" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
}

function Icon({ name, size = 18 }: { name: keyof typeof icons; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{icons[name]}</svg>
}

type Message = { role: 'user' | 'assistant'; text: string }
type Conversation = { id: number; title: string; messages: Message[] }

const suggestions = [
  { title: 'Help me write', prompt: 'Help me write a clear, friendly email to reschedule a meeting.' },
  { title: 'Explain a topic', prompt: 'Explain how solar panels work in simple terms.' },
  { title: 'Brainstorm ideas', prompt: 'Give me some creative ideas for a relaxing weekend.' },
  { title: 'Make a plan', prompt: 'Help me make a simple plan to learn a new skill.' },
]

function AssistantMark({ small = false }: { small?: boolean }) {
  return <span className={`grid shrink-0 place-items-center rounded-full bg-[#e8e5dc] text-[#765b3e] ${small ? 'size-8' : 'size-10'}`}><Icon name="spark" size={small ? 17 : 20} /></span>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function MessageView({ message }: { message: Message }) {
  if (message.role === 'user') {
    return <div className="flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-[22px] rounded-br-md bg-[#eeece6] px-5 py-3.5 text-[15px] leading-7 text-[#292821] sm:max-w-[75%]">{message.text}</div>
    </div>
  }

  return <div className="flex items-start gap-3 sm:gap-4">
    <AssistantMark small />
    <div className="min-w-0 flex-1 pt-1">
      <p className="mb-2 text-sm font-semibold text-[#39372f]">Prion</p>
      <p className="whitespace-pre-wrap text-[15px] leading-7 text-[#4c4a43]">{message.text}</p>
    </div>
  </div>
}

export default function App() {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [loadingIds, setLoadingIds] = useState<number[]>([])
  const [apiErrors, setApiErrors] = useState<Record<number, string>>({})
  const [apiStatus, setApiStatus] = useState<'checking' | 'ready' | 'setup' | 'offline'>('checking')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const nextId = useRef(1)
  const conversation = conversations.find(item => item.id === activeId)
  const filteredConversations = conversations.filter(item => item.title.toLowerCase().includes(search.toLowerCase()))
  const isLoading = activeId !== null && loadingIds.includes(activeId)

  useEffect(() => {
    let active = true
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    async function checkStatus() {
      try {
        const response = await fetch('/api/status')
        if (!response.ok) throw new Error('Status check failed.')
        const result: unknown = await response.json()
        if (!isRecord(result) || typeof result.configured !== 'boolean') throw new Error('Invalid status response.')
        if (active) setApiStatus(result.configured ? 'ready' : 'setup')
      } catch {
        if (!active) return
        setApiStatus('offline')
        retryTimer = setTimeout(checkStatus, 3000)
      }
    }

    void checkStatus()
    return () => {
      active = false
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [])

  function newChat() {
    setActiveId(null)
    setDraft('')
    setMobileOpen(false)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  async function requestReply(id: number, messages: Message[]) {
    setLoadingIds(previous => previous.includes(id) ? previous : [...previous, id])
    setApiErrors(previous => {
      const next = { ...previous }
      delete next[id]
      return next
    })

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: messages.slice(-40).map(message => ({ role: message.role, content: message.text })),
        }),
      })
      let result: unknown
      try {
        result = await response.json()
      } catch {
        throw new Error('The chat server returned an invalid response.')
      }
      if (!response.ok) {
        const message = isRecord(result) && typeof result.error === 'string' ? result.error : `The request failed (${response.status}).`
        throw new Error(message)
      }
      if (!isRecord(result) || typeof result.reply !== 'string' || !result.reply.trim()) {
        throw new Error('The AI returned an empty response. Please try again.')
      }
      const answer: Message = { role: 'assistant', text: result.reply }
      setConversations(previous => previous.map(item => item.id === id
        ? { ...item, messages: [...item.messages, answer] }
        : item))
    } catch (error) {
      setApiErrors(previous => ({
        ...previous,
        [id]: error instanceof Error ? error.message : 'An unexpected error occurred. Please try again.',
      }))
    } finally {
      setLoadingIds(previous => previous.filter(item => item !== id))
    }
  }

  function send(text: string) {
    const prompt = text.trim()
    if (!prompt || isLoading) return

    const id = activeId ?? nextId.current++
    const title = prompt.length > 34 ? `${prompt.slice(0, 33)}…` : prompt
    const messages: Message[] = [...(conversation?.messages ?? []), { role: 'user', text: prompt }]

    setConversations(previous => {
      const exists = previous.some(item => item.id === id)
      if (!exists) return [{ id, title, messages }, ...previous]
      return previous.map(item => item.id === id ? { ...item, messages } : item)
    })
    setActiveId(id)
    setDraft('')
    setMobileOpen(false)
    void requestReply(id, messages)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    send(draft)
  }

  return <div className="min-h-dvh bg-[#faf9f6] text-[#292821] md:grid md:grid-cols-[264px_minmax(0,1fr)]">
    {mobileOpen && <button className="fixed inset-0 z-20 bg-black/25 md:hidden" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
    <aside id="sidebar" className={`${mobileOpen ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-30 w-[min(280px,86vw)] flex-col border-r border-[#e8e5de] bg-[#f3f1ec] px-4 pb-4 pt-5 md:sticky md:top-0 md:flex md:h-dvh md:w-full`}>
      <div className="mb-7 flex items-center gap-3 px-2">
        <AssistantMark />
        <div><p className="text-[20px] font-semibold tracking-[-.045em]">Prion<span className="text-[#967656]">.</span></p><p className="text-[11px] tracking-[.12em] text-[#77746b]">A THOUGHTFUL ASSISTANT</p></div>
      </div>

      <button onClick={newChat} className="flex min-h-11 items-center gap-2.5 rounded-xl bg-[#e9e6de] px-3 text-sm font-medium hover:bg-[#e1ddd3]">
        <Icon name="plus" size={17} /> New chat
      </button>
      <label className="mt-4 flex min-h-10 items-center gap-2 rounded-xl px-3 text-[#77746b] focus-within:bg-white">
        <Icon name="search" size={16} />
        <input value={search} onChange={event => setSearch(event.target.value)} aria-label="Search chats" placeholder="Search chats" className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-[#858278]" />
      </label>

      <div className="mt-7 min-h-0 flex-1 overflow-y-auto">
        <p className="mb-2 px-3 text-[11px] font-medium tracking-[.12em] text-[#77746b]">RECENT</p>
        {filteredConversations.length ? <nav aria-label="Recent chats" className="space-y-1">
          {filteredConversations.map(item => <button key={item.id} onClick={() => { setActiveId(item.id); setMobileOpen(false) }} aria-current={item.id === activeId ? 'page' : undefined} className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm ${item.id === activeId ? 'bg-[#e6e2d9] text-[#292821]' : 'text-[#656259] hover:bg-[#eae8e1]'}`}>
            <Icon name="chat" size={16} /><span className="truncate">{item.title}</span>
          </button>)}
        </nav> : <p className="px-3 py-2 text-sm leading-6 text-[#77746b]">{search ? 'No matching chats.' : 'Your conversations will appear here.'}</p>}
      </div>

      <div className="border-t border-[#e2dfd7] pt-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <span className="grid size-9 place-items-center rounded-full bg-[#e2dfd5] text-sm font-semibold text-[#5b564b]">P</span>
          <div className="min-w-0"><p className="text-sm font-medium">Prion</p><p className="text-xs text-[#77746b]">{apiStatus === 'ready' ? 'API key set' : apiStatus === 'setup' ? 'Setup required' : apiStatus === 'offline' ? 'Server offline' : 'Checking API'}</p></div>
          <span className={`ml-auto size-2 rounded-full ${apiStatus === 'ready' ? 'bg-[#91a16e]' : apiStatus === 'offline' ? 'bg-[#c66b5e]' : 'bg-[#b3a78f]'}`} aria-label={`API status: ${apiStatus}`} />
        </div>
      </div>
    </aside>

    <main className="flex min-h-dvh min-w-0 flex-col">
      <header className="flex min-h-[60px] items-center justify-between border-b border-[#eeece6] px-4 sm:px-7">
        <div className="flex min-w-0 items-center gap-2.5">
          <button onClick={() => setMobileOpen(!mobileOpen)} aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'} aria-controls="sidebar" aria-expanded={mobileOpen} className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-[#f0eee8] md:hidden"><Icon name="menu" /></button>
          <span className="truncate text-sm font-medium">{conversation?.title ?? 'New chat'}</span>
        </div>
        <span className={`flex shrink-0 items-center gap-2 rounded-full border border-[#e8e5de] bg-white/70 px-3 py-1.5 text-xs ${apiStatus === 'ready' ? 'text-[#526b3e]' : apiStatus === 'offline' ? 'text-[#9b493e]' : 'text-[#706d64]'}`}>
          <span className={`size-1.5 rounded-full ${apiStatus === 'ready' ? 'bg-[#91a16e]' : apiStatus === 'offline' ? 'bg-[#c66b5e]' : 'bg-[#b3a78f]'}`} />
          {apiStatus === 'ready' ? 'NVIDIA configured' : apiStatus === 'setup' ? 'API key needed' : apiStatus === 'offline' ? 'Server offline' : 'Connecting…'}
        </span>
      </header>

      <section className="mx-auto flex w-full max-w-[820px] flex-1 flex-col px-4 pb-5 sm:px-8">
        {conversation ? <div className="space-y-9 py-8 sm:py-12" aria-label="Conversation" aria-live="polite">
          {conversation.messages.map((message, index) => <MessageView key={`${conversation.id}-${index}`} message={message} />)}
          {loadingIds.includes(conversation.id) && <div className="flex items-center gap-3 text-sm text-[#77746b]" role="status"><AssistantMark small /><span>Prion is thinking…</span></div>}
          {apiErrors[conversation.id] && <div className="ml-11 rounded-xl border border-[#e8d8d2] bg-[#fff7f4] p-4 text-sm text-[#783d34]" role="alert">
            <p>{apiErrors[conversation.id]}</p>
            <button onClick={() => void requestReply(conversation.id, conversation.messages)} className="mt-3 min-h-10 rounded-lg border border-[#dfc6bf] px-3 font-medium hover:bg-[#f9eae5]">Retry</button>
          </div>}
        </div> : <div className="flex flex-1 flex-col justify-center pb-8">
          <div className="mb-8 text-center">
            <AssistantMark />
            <h1 className="mt-5 text-[34px] font-medium tracking-[-.055em] sm:text-[42px]">What can I help with?</h1>
            <p className="mt-2 text-[15px] leading-6 text-[#77746b]">A calm space to think, write, and explore ideas.</p>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {suggestions.map((item, index) => <button key={item.title} onClick={() => send(item.prompt)} className="group min-h-[88px] rounded-2xl border border-[#e9e6df] bg-white/70 p-4 text-left transition-colors hover:border-[#d3c7b5] hover:bg-white">
              <span className="mb-2 block text-sm font-medium">{item.title}</span>
              <span className="block text-sm leading-5 text-[#77746b]">{item.prompt}</span>
              <span className="sr-only">Suggestion {index + 1}</span>
            </button>)}
          </div>
        </div>}

        <div className="mt-auto pt-5">
          <form onSubmit={submit} className="rounded-2xl border border-[#e3e0d8] bg-white p-2 shadow-[0_8px_30px_#2928210a] focus-within:border-[#c5b59f]">
            <textarea ref={inputRef} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(draft) } }} aria-label="Message Prion" placeholder="Message Prion…" maxLength={4000} rows={2} className="block max-h-40 min-h-14 w-full resize-y rounded-xl bg-transparent px-3 py-2.5 text-[15px] leading-6 placeholder:text-[#8b887e]" />
            <div className="flex items-center justify-between gap-3 px-2 pb-1">
              <span className="text-xs text-[#858278]">Enter to send · Shift + Enter for a new line</span>
              <button type="submit" aria-label="Send message" disabled={!draft.trim() || isLoading} className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#765b3e] text-white transition-colors enabled:hover:bg-[#60482f] disabled:bg-[#e8e5de] disabled:text-[#a7a399]"><Icon name="arrow" size={19} /></button>
            </div>
          </form>
          <p className="mt-3 text-center text-xs text-[#858278]">
            {apiStatus === 'setup'
              ? 'Copy .env.example to .env and add your NVIDIA API key.'
              : apiStatus === 'offline'
                ? 'AI server unavailable. Check that the app server is running.'
                : 'Powered by NVIDIA NIM · Check your plan for API usage limits or charges.'}
          </p>
        </div>
      </section>
    </main>
  </div>
}
