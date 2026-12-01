import { clsx } from 'clsx'
import { X, Loader2 } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react'

// ---------- Botão ----------

type Variante = 'primario' | 'secundario' | 'fantasma' | 'perigo'

const VARIANTES: Record<Variante, string> = {
  primario: 'bg-accent text-on-accent hover:bg-accent-hover titulo text-sm tracking-wider',
  secundario: 'bg-card border border-border text-text hover:bg-card2 font-semibold text-sm',
  fantasma: 'text-muted hover:text-text hover:bg-card2 font-medium text-sm',
  perigo: 'bg-card border border-border text-accent hover:bg-accent-soft font-semibold text-sm',
}

export function Botao({
  variante = 'primario',
  carregando,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; carregando?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled || carregando}
      className={clsx(
        'inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTES[variante],
        className,
      )}
      {...props}
    >
      {carregando && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  )
}

export function BotaoIcone({
  rotulo,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { rotulo: string }) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      className={clsx(
        'inline-flex size-9 items-center justify-center rounded-xl border border-border bg-card text-muted',
        'transition-colors hover:bg-card2 hover:text-text focus-visible:outline-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

// ---------- Cartão, ícone em quadrado, spinner ----------

export function Cartao({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx('rounded-2xl border border-border bg-card', className)}>{children}</div>
}

export function IconeQuadrado({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent',
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
      <Loader2 className="size-4 animate-spin" />
      {texto}
    </div>
  )
}

export function MensagemErro({ erro }: { erro: unknown }) {
  return (
    <div role="alert" className="rounded-xl border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-text">
      {erro instanceof Error ? erro.message : 'Algo deu errado.'}
    </div>
  )
}

// ---------- Selo (badge) ----------

export type Tom = 'neutro' | 'sucesso' | 'aviso' | 'perigo' | 'info' | 'destaque'

const TONS: Record<Tom, string> = {
  neutro: 'bg-card2 text-muted border-border',
  sucesso: 'bg-success-soft text-success border-success/30',
  aviso: 'bg-warning-soft text-warning border-warning/30',
  perigo: 'bg-accent-soft text-accent border-accent/30',
  info: 'bg-info-soft text-info border-info/30',
  destaque: 'bg-accent text-on-accent border-accent',
}

export function Selo({ tom = 'neutro', className, children }: { tom?: Tom; className?: string; children: ReactNode }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        TONS[tom],
        className,
      )}
    >
      {children}
    </span>
  )
}

// ---------- Campo de formulário ----------

export function Campo({
  rotulo,
  dica,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { rotulo: string; dica?: string }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="rotulo mb-1.5 block">
        {rotulo}
        {dica && <span className="ml-1 normal-case tracking-normal text-muted2">{dica}</span>}
      </label>
      <input
        id={id}
        className={clsx(
          'h-11 w-full rounded-xl border border-border bg-card2 px-3.5 text-sm text-text placeholder:text-muted2',
          'outline-none transition-colors focus:border-accent',
        )}
        {...props}
      />
    </div>
  )
}

// ---------- Modal ----------

export function Modal({
  aberto,
  aoFechar,
  titulo,
  icone,
  rodape,
  largura = 'max-w-lg',
  children,
}: {
  aberto: boolean
  aoFechar: () => void
  titulo: ReactNode
  icone?: ReactNode
  rodape?: ReactNode
  largura?: string
  children: ReactNode
}) {
  useEffect(() => {
    if (!aberto) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar()
    document.addEventListener('keydown', esc)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', esc)
      document.body.style.overflow = overflow
    }
  }, [aberto, aoFechar])

  if (!aberto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-overlay backdrop-blur-sm" onClick={aoFechar} />
      <div
        role="dialog"
        aria-modal="true"
        className={clsx(
          'relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-border bg-card shadow-2xl sm:rounded-3xl',
          largura,
        )}
      >
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          {icone && <IconeQuadrado>{icone}</IconeQuadrado>}
          <h2 className="titulo min-w-0 flex-1 text-lg">{titulo}</h2>
          <button
            type="button"
            onClick={aoFechar}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-muted hover:bg-card2 hover:text-text"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {rodape && <div className="border-t border-border px-5 py-4">{rodape}</div>}
      </div>
    </div>
  )
}

// ---------- Avisos (toasts) ----------

interface Aviso {
  id: number
  texto: string
  tom: 'sucesso' | 'perigo' | 'info'
}

const AvisosCtx = createContext<(texto: string, tom?: Aviso['tom']) => void>(() => {})

export function AvisosProvider({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([])
  const avisar = useCallback((texto: string, tom: Aviso['tom'] = 'sucesso') => {
    const id = Date.now() + Math.random()
    setAvisos((a) => [...a, { id, texto, tom }])
    setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== id)), 4500)
  }, [])
  return (
    <AvisosCtx.Provider value={avisar}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex flex-col items-center gap-2 px-4"
      >
        {avisos.map((a) => (
          <div
            key={a.id}
            className={clsx(
              'pointer-events-auto max-w-md rounded-xl border bg-card px-4 py-3 text-sm font-medium shadow-xl',
              a.tom === 'sucesso' && 'border-success/40',
              a.tom === 'perigo' && 'border-accent/60',
              a.tom === 'info' && 'border-info/40',
            )}
          >
            {a.texto}
          </div>
        ))}
      </div>
    </AvisosCtx.Provider>
  )
}

export const useAvisos = () => useContext(AvisosCtx)
