import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clsx } from 'clsx'
import { Pencil, Plus, UserPlus, Users } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Botao, BotaoIcone, Campo, Carregando, Cartao, IconeQuadrado, MensagemErro, Modal, Selo, useAvisos } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { formatarDataHora, ROTULO_PERFIL } from '../lib/formato'
import type { Perfil, Usuario } from '../lib/tipos'

const PERFIS: { valor: Perfil; descricao: string }[] = [
  { valor: 'auditor', descricao: 'Grava áudios e vê as próprias auditorias' },
  { valor: 'revisor', descricao: 'Vê todas as auditorias e relatórios' },
  { valor: 'admin', descricao: 'Tudo, mais a gestão de usuários' },
]

function FormUsuario({ usuario, aoFechar }: { usuario: Usuario | 'novo' | null; aoFechar: () => void }) {
  const { usuario: eu } = useAuth()
  const avisar = useAvisos()
  const queryClient = useQueryClient()
  const novo = usuario === 'novo'
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [perfil, setPerfil] = useState<Perfil>('auditor')
  const [crn, setCrn] = useState('')
  const [senha, setSenha] = useState('')
  const [ativo, setAtivo] = useState(true)

  useEffect(() => {
    const u = usuario && usuario !== 'novo' ? usuario : null
    setNome(u?.nome ?? '')
    setEmail(u?.email ?? '')
    setPerfil(u?.perfil ?? 'auditor')
    setCrn(u?.crn ?? '')
    setSenha('')
    setAtivo(u?.ativo ?? true)
  }, [usuario])

  const salvar = useMutation({
    mutationFn: () =>
      novo
        ? api.post<Usuario>('/usuarios', { nome, email, perfil, crn, senha })
        : api.put<Usuario>(`/usuarios/${(usuario as Usuario).id}`, { nome, perfil, crn, ativo, senha: senha || null }),
    onSuccess: (u) => {
      avisar(novo ? `Usuário ${u.nome} criado.` : 'Usuário atualizado.')
      queryClient.invalidateQueries({ queryKey: ['usuarios'] })
      aoFechar()
    },
  })

  const eMesmo = usuario !== 'novo' && usuario?.id === eu?.id
  const enviar = (e: FormEvent) => {
    e.preventDefault()
    salvar.mutate()
  }

  return (
    <Modal
      aberto={!!usuario}
      aoFechar={aoFechar}
      titulo={novo ? 'Novo usuário' : 'Editar usuário'}
      icone={novo ? <UserPlus className="size-5" /> : <Pencil className="size-5" />}
      rodape={
        <div className="flex justify-end gap-2">
          <Botao variante="fantasma" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-usuario" carregando={salvar.isPending}>
            Salvar
          </Botao>
        </div>
      }
    >
      <form id="form-usuario" onSubmit={enviar} className="space-y-4">
        <Campo rotulo="Nome" value={nome} onChange={(e) => setNome(e.target.value)} required />
        <Campo
          rotulo="E-mail"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={!novo}
          required
        />
        <div>
          <div className="rotulo mb-1.5">Perfil</div>
          <div className="grid gap-2">
            {PERFIS.map((p) => (
              <label
                key={p.valor}
                className={clsx(
                  'flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5',
                  perfil === p.valor ? 'border-accent bg-accent-soft' : 'border-border bg-card2',
                  eMesmo && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="radio"
                  name="perfil"
                  className="accent-[var(--accent)]"
                  checked={perfil === p.valor}
                  disabled={eMesmo}
                  onChange={() => setPerfil(p.valor)}
                />
                <span className="text-sm font-semibold">{ROTULO_PERFIL[p.valor]}</span>
                <span className="text-xs text-muted">{p.descricao}</span>
              </label>
            ))}
          </div>
        </div>
        <Campo rotulo="CRN" dica="(opcional)" value={crn} onChange={(e) => setCrn(e.target.value)} />
        <Campo
          rotulo={novo ? 'Senha' : 'Nova senha'}
          dica={novo ? '(mín. 8 caracteres)' : '(deixe em branco para manter)'}
          type="password"
          autoComplete="new-password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          required={novo}
          minLength={8}
        />
        {!novo && (
          <label className={clsx('flex items-center gap-2 text-sm', eMesmo && 'opacity-60')}>
            <input
              type="checkbox"
              className="size-4 accent-[var(--accent)]"
              checked={ativo}
              disabled={eMesmo}
              onChange={(e) => setAtivo(e.target.checked)}
            />
            Usuário ativo (desmarque para bloquear o acesso)
          </label>
        )}
        {salvar.error && <MensagemErro erro={salvar.error} />}
      </form>
    </Modal>
  )
}

export function Usuarios() {
  const [editando, setEditando] = useState<Usuario | 'novo' | null>(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['usuarios'], queryFn: () => api.get<Usuario[]>('/usuarios') })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <IconeQuadrado>
          <Users className="size-5" />
        </IconeQuadrado>
        <div className="mr-auto">
          <h1 className="titulo text-2xl">Usuários</h1>
          <p className="text-sm text-muted">Quem acessa o sistema e com qual perfil</p>
        </div>
        <Botao onClick={() => setEditando('novo')}>
          <Plus className="size-4" />
          Novo usuário
        </Botao>
      </div>

      {error ? (
        <MensagemErro erro={error} />
      ) : isLoading || !data ? (
        <Carregando />
      ) : (
        <Cartao className="overflow-hidden">
          <ul className="divide-y divide-border">
            {data.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{u.nome}</span>
                    <Selo tom={u.perfil === 'admin' ? 'destaque' : u.perfil === 'revisor' ? 'info' : 'neutro'}>
                      {ROTULO_PERFIL[u.perfil]}
                    </Selo>
                    {!u.ativo && <Selo tom="perigo">Inativo</Selo>}
                  </div>
                  <div className="truncate text-xs text-muted">
                    {u.email}
                    {u.crn && ` · ${u.crn}`} · desde {formatarDataHora(u.criadoEm)}
                  </div>
                </div>
                <BotaoIcone rotulo={`Editar ${u.nome}`} onClick={() => setEditando(u)}>
                  <Pencil className="size-4" />
                </BotaoIcone>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      <FormUsuario usuario={editando} aoFechar={() => setEditando(null)} />
    </div>
  )
}
