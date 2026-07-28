import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'

type Tone = 'casual' | 'professional'
type Provider = 'openai' | 'claude'

function enforceLinkedInLimit(message: string) {
  if (message.length <= 300) return message
  const shortened = message.slice(0, 297)
  const lastSpace = shortened.lastIndexOf(' ')
  return `${shortened.slice(0, lastSpace > 240 ? lastSpace : 297).trimEnd()}...`
}

function Sparkles({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2.8c.45 4.85 2.72 7.12 7.2 7.58-4.48.45-6.75 2.72-7.2 7.57-.45-4.85-2.72-7.12-7.2-7.57C9.28 9.92 11.55 7.65 12 2.8Z" fill="currentColor" />
      <path d="M19.2 16.2c.16 1.72.96 2.52 2.55 2.68-1.59.16-2.39.96-2.55 2.67-.16-1.71-.96-2.51-2.55-2.67 1.59-.16 2.39-.96 2.55-2.68ZM5.2 2.3c.12 1.3.72 1.9 1.92 2.02-1.2.12-1.8.72-1.92 2.02-.12-1.3-.72-1.9-1.92-2.02 1.2-.12 1.8-.72 1.92-2.02Z" fill="currentColor" />
    </svg>
  )
}

function App() {
  const [recipientName, setRecipientName] = useState('')
  const [recipientHeadline, setRecipientHeadline] = useState('')
  const [recipientAbout, setRecipientAbout] = useState('')
  const [recipientExperience, setRecipientExperience] = useState('')
  const [recipientHighlights, setRecipientHighlights] = useState('')
  const [description, setDescription] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [provider, setProvider] = useState<Provider>('claude')
  const [showKey, setShowKey] = useState(false)
  const [tone, setTone] = useState<Tone>('professional')
  const [count, setCount] = useState(3)
  const [messages, setMessages] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState<number | null>(null)

  const canGenerate = useMemo(() => recipientHeadline.trim() && description.trim() && apiKey.trim(), [recipientHeadline, description, apiKey])

  async function generate(event: FormEvent) {
    event.preventDefault()
    if (!canGenerate) {
      const missingFields = [
        !recipientHeadline.trim() && "their headline",
        !description.trim() && 'your profile description',
        !apiKey.trim() && `your ${provider === 'openai' ? 'OpenAI' : 'Claude'} API key`,
      ].filter(Boolean)
      setError(`Please add ${missingFields.join(', ').replace(/, ([^,]*)$/, ', and $1')} to continue.`)
      return
    }

    setLoading(true)
    setError('')
    try {
      const instructions = `You write concise LinkedIn connection notes from a sender to a recipient. Return exactly ${count} distinct messages. Every complete message must be no more than 300 characters, including its greeting, spaces, and punctuation. Each message must be natural, respectful, and free of invented facts. Use a ${tone} tone. Keep the recipient's LinkedIn profile and the sender's background clearly separated; never attribute one person's details to the other. Mention one or two specific, relevant details from the recipient's supplied profile and connect them naturally to the sender's real background. Ask to connect and learn, not for a referral. Do not mention that you are AI.`
      const profileContext = `Recipient's LinkedIn profile:\nName: ${recipientName.trim() || 'Not provided'}\nHeadline: ${recipientHeadline.trim()}\nAbout: ${recipientAbout.trim() || 'Not provided'}\nExperience: ${recipientExperience.trim() || 'Not provided'}\nProjects and other highlights: ${recipientHighlights.trim() || 'Not provided'}\n\nSender's background:\n${description.trim()}`
      let generatedMessages: string[]

      if (provider === 'openai') {
        const response = await fetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
          body: JSON.stringify({
            model: 'gpt-5.6-sol',
            input: [
              { role: 'developer', content: instructions },
              { role: 'user', content: profileContext },
            ],
            text: {
              format: {
                type: 'json_schema',
                name: 'linkedin_messages',
                strict: true,
                schema: {
                  type: 'object',
                  properties: { messages: { type: 'array', items: { type: 'string', maxLength: 300 }, minItems: count, maxItems: count } },
                  required: ['messages'],
                  additionalProperties: false,
                },
              },
            },
          }),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data?.error?.message || 'The OpenAI request could not be completed.')
        const raw = data.output_text ?? data.output?.flatMap((item: { content?: { text?: string }[] }) => item.content ?? []).find((item: { text?: string }) => item.text)?.text
        if (!raw) throw new Error('OpenAI returned an empty response. Please try again.')
        generatedMessages = JSON.parse(raw).messages
      } else {
        const response = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey.trim(),
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model: 'claude-sonnet-4-6',
            max_tokens: 800,
            system: `${instructions} Respond only with valid JSON in this exact shape: {"messages":["message 1"]}. Do not use markdown fences or add commentary.`,
            messages: [{ role: 'user', content: profileContext }],
          }),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data?.error?.message || 'The Claude request could not be completed.')
        const raw = data.content?.find((item: { type?: string; text?: string }) => item.type === 'text')?.text
        if (!raw) throw new Error('Claude returned an empty response. Please try again.')
        generatedMessages = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '')).messages
      }

      if (!Array.isArray(generatedMessages)) throw new Error('The response format was not recognized.')
      setMessages(generatedMessages.slice(0, count).map(enforceLinkedInLimit))
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function copyMessage(message: string, index: number) {
    await navigator.clipboard.writeText(message)
    setCopied(index)
    window.setTimeout(() => setCopied(null), 1600)
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="ConnectAI home">
          <span className="brand-mark"><Sparkles size={17} /></span>
          <span>Connect<span>AI</span></span>
        </a>
        <div className="secure-note"><span className="status-dot" /> Your API key stays private</div>
      </header>

      <main id="top">
        <section className="intro">
          <div className="eyebrow"><Sparkles size={15} /> AI-POWERED OUTREACH</div>
          <h1>Turn profiles into<br /><em>real conversations.</em></h1>
          <p>Add the most relevant parts of their profile and tell us about yourself. Get thoughtful connection messages in seconds.</p>
        </section>

        <div className="workspace">
          <form className="form-card" onSubmit={generate}>
            <div className="card-heading">
              <span className="step-number">1</span>
              <div><h2>Introduce yourself and your connection</h2><p>Start with the essentials. Add more detail for stronger personalization.</p></div>
            </div>

            <div className="recipient-basics">
              <div><label htmlFor="recipient-name">Their name <span className="optional">Optional</span></label><input id="recipient-name" className="plain-input" value={recipientName} onChange={(e) => setRecipientName(e.target.value.slice(0, 100))} placeholder="Maya Chen" /></div>
              <div><label htmlFor="recipient-headline">Their headline</label><input id="recipient-headline" className="plain-input" value={recipientHeadline} onChange={(e) => setRecipientHeadline(e.target.value.slice(0, 300))} placeholder="VP of Product at Northstar · Design systems" /></div>
            </div>

            <details className="profile-details">
              <summary><span>＋ Add more profile details</span><small>Optional, but recommended</small></summary>
              <div className="details-content">
                <div className="label-row"><label htmlFor="recipient-about">About section</label><span>{recipientAbout.length} / 1000</span></div>
                <textarea id="recipient-about" value={recipientAbout} onChange={(e) => setRecipientAbout(e.target.value.slice(0, 1000))} rows={4} placeholder="Paste the most relevant parts of their About section." />

                <div className="label-row"><label htmlFor="recipient-experience">Experience</label><span>{recipientExperience.length} / 1200</span></div>
                <textarea id="recipient-experience" value={recipientExperience} onChange={(e) => setRecipientExperience(e.target.value.slice(0, 1200))} rows={4} placeholder="Paste relevant roles, responsibilities, or accomplishments." />

                <div className="label-row"><label htmlFor="recipient-highlights">Projects and other highlights</label><span>{recipientHighlights.length} / 800</span></div>
                <textarea id="recipient-highlights" value={recipientHighlights} onChange={(e) => setRecipientHighlights(e.target.value.slice(0, 800))} rows={3} placeholder="Projects, posts, education, awards, volunteering, or interests." />
              </div>
            </details>

            <div className="label-row"><label htmlFor="description">Your profile description</label><span>{description.length} / 800</span></div>
            <textarea id="description" value={description} onChange={(e) => setDescription(e.target.value.slice(0, 800))} rows={4} placeholder="Example: CS student at UNC, software engineering intern, interested in fintech and learning from experienced product leaders." />

            <fieldset className="provider-field"><legend>AI provider</legend><div className="provider-control"><button type="button" className={provider === 'openai' ? 'active' : ''} onClick={() => { setProvider('openai'); setApiKey('') }}>OpenAI</button><button type="button" className={provider === 'claude' ? 'active' : ''} onClick={() => { setProvider('claude'); setApiKey('') }}>Claude</button></div></fieldset>

            <label htmlFor="api-key">API key</label>
            <div className="input-wrap key-wrap"><span className="input-icon key-icon">⌁</span><input id="api-key" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={provider === 'openai' ? 'sk-...' : 'sk-ant-...'} autoComplete="off" /><button type="button" className="show-key" onClick={() => setShowKey((value) => !value)}>{showKey ? 'Hide' : 'Show'}</button></div>
            <p className="helper">Used only for this request. Never stored.</p>

            <div className="controls-row">
              <fieldset><legend>Tone</legend><div className="segment-control"><button type="button" className={tone === 'casual' ? 'active' : ''} onClick={() => setTone('casual')}>☕ Casual</button><button type="button" className={tone === 'professional' ? 'active' : ''} onClick={() => setTone('professional')}>◇ Professional</button></div></fieldset>
              <fieldset><legend>Responses</legend><div className="count-control">{[1, 2, 3].map((value) => <button type="button" className={count === value ? 'active' : ''} onClick={() => setCount(value)} key={value}>{value}</button>)}</div></fieldset>
            </div>

            {error && <div className="error" role="alert">{error}</div>}
            <button className="generate-button" type="submit" disabled={loading}><Sparkles size={19} /> {loading ? 'Writing your messages…' : 'Generate messages'} <span>→</span></button>
          </form>

          <section className="results-card" aria-live="polite">
            <div className="results-heading"><div><span className="step-number">2</span><h2>Your messages</h2></div><span>{messages.length} OPTIONS</span></div>
            <p className="results-subtitle">Pick your favorite, make it yours, and start a conversation.</p>
            <div className="message-list">
              {!loading && messages.length === 0 && (
                <div className="empty-state">
                  <span><Sparkles size={21} /></span>
                  <h3>Your messages will appear here</h3>
                  <p>Complete the form and generate up to three personalized connection notes.</p>
                </div>
              )}
              {loading ? [0, 1, 2].slice(0, count).map((item) => <div className="message-card skeleton" key={item}><i /><i /><i /></div>) : messages.map((message, index) => (
                <article className="message-card" key={`${message}-${index}`}>
                  <div className="message-meta"><span>OPTION {index + 1}</span><span>{message.length} chars</span></div>
                  <p>{message}</p>
                  <button type="button" onClick={() => copyMessage(message, index)}>{copied === index ? '✓ Copied' : '▢ Copy message'}</button>
                </article>
              ))}
            </div>
            <div className="tip"><span>✦</span><p><strong>Make it yours</strong><br />Add a detail only you would know before sending. The best connections start with something genuine.</p></div>
          </section>
        </div>
      </main>

      <footer><span><Sparkles size={13} /> ConnectAI</span><span>Built for better conversations, not more noise.</span></footer>
    </div>
  )
}

export default App
