import { Mic } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { BotaoTema } from '../components/Layout'
import { Botao, Campo, IconeQuadrado, MensagemErro } from '../components/ui'
import { useAuth } from '../lib/auth'

export function Login() {
  const { usuario, entrar } = useAuth()
  const navegar = useNavigate()
  const local = useLocation()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<unknown>(null)
  const [enviando, setEnviando] = useState(false)

  const destino = (local.state as { de?: string } | null)?.de ?? '/'
  if (usuario) return <Navigate to={destino} replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      await entrar(email, senha)
      navegar(destino, { replace: true })
    } catch (err) {
      setErro(err)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="absolute right-4 top-4">
        <BotaoTema />
      </div>
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <IconeQuadrado className="mb-4 size-12">
            <Mic className="size-6" />
          </IconeQuadrado>
          <h1 className="titulo text-2xl">Auditoria por voz</h1>
          <p className="mt-1 text-sm text-muted">Acesso ao sistema</p>
        </div>

        <form onSubmit={enviar} className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <Campo
            rotulo="E-mail"
            type="email"
            autoComplete="username"
            placeholder="voce@empresa.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Campo
            rotulo="Senha"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            required
          />
          {erro != null && <MensagemErro erro={erro} />}
          <Botao type="submit" carregando={enviando} className="h-12 w-full">
            Entrar
          </Botao>
        </form>

        <p className="mt-6 text-center text-xs text-muted">
          Primeiro acesso? <span className="font-semibold text-accent">Peça o acesso ao administrador</span>
        </p>
      </div>
    </div>
  )
}
