import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Loader2, Mic, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Botao, MensagemErro, Modal } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import type { AuditoriaResumo, Checklist, Ref, Unidade } from '../lib/tipos'

/** Bloco de uma etapa: mostra as opções, ou a escolhida em destaque com um X para trocar. */
function Etapa<T extends Ref>({
  rotulo,
  opcoes,
  carregando,
  escolhida,
  aoEscolher,
  detalhe,
  vazio,
}: {
  rotulo: string
  opcoes: T[] | undefined
  carregando: boolean
  escolhida: T | null
  aoEscolher: (o: T | null) => void
  detalhe?: (o: T) => ReactNode
  vazio: string
}) {
  return (
    <section>
      <div className="rotulo mb-2">{rotulo}</div>
      {escolhida ? (
        <div className="flex items-center gap-3 rounded-2xl bg-accent px-4 py-3.5 text-on-accent shadow-lg shadow-accent/20">
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{escolhida.nome}</div>
            {detalhe && <div className="text-xs opacity-85">{detalhe(escolhida)}</div>}
          </div>
          <button
            type="button"
            aria-label={`Trocar ${rotulo.toLowerCase()}`}
            onClick={() => aoEscolher(null)}
            className="rounded-lg p-1 hover:bg-black/15"
          >
            <X className="size-5" />
          </button>
        </div>
      ) : carregando ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" /> Carregando…
        </div>
      ) : !opcoes?.length ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-4 text-sm text-muted">{vazio}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {opcoes.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => aoEscolher(o)}
              className="rounded-2xl border border-border bg-card2 px-4 py-4 text-center transition-colors hover:border-accent"
            >
              <div className="font-semibold">{o.nome}</div>
              {detalhe && <div className="mt-0.5 text-xs text-muted">{detalhe(o)}</div>}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

export function NovaAuditoriaModal({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  const { usuario } = useAuth()
  const navegar = useNavigate()
  const queryClient = useQueryClient()
  const [cliente, setCliente] = useState<Ref | null>(null)
  const [unidade, setUnidade] = useState<Unidade | null>(null)
  const [checklist, setChecklist] = useState<Checklist | null>(null)

  useEffect(() => {
    if (!aberto) {
      setCliente(null)
      setUnidade(null)
      setChecklist(null)
    }
  }, [aberto])

  const clientes = useQuery({ queryKey: ['clientes'], queryFn: () => api.get<Ref[]>('/clientes'), enabled: aberto })
  const unidades = useQuery({
    queryKey: ['unidades', cliente?.id],
    queryFn: () => api.get<Unidade[]>(`/clientes/${cliente!.id}/unidades`),
    enabled: !!cliente,
  })
  const checklists = useQuery({
    queryKey: ['checklists', cliente?.id],
    queryFn: () => api.get<Checklist[]>(`/checklists?clienteId=${encodeURIComponent(cliente!.id)}`),
    enabled: !!unidade,
  })

  const criar = useMutation({
    mutationFn: () =>
      api.post<AuditoriaResumo>('/auditorias', { unidadeId: unidade!.id, checklistId: checklist!.id }),
    onSuccess: (a) => {
      queryClient.invalidateQueries({ queryKey: ['auditorias'] })
      aoFechar()
      navegar(`/auditorias/${a.id}`)
    },
  })

  const trocarCliente = (c: Ref | null) => {
    setCliente(c)
    setUnidade(null)
    setChecklist(null)
  }
  const trocarUnidade = (u: Unidade | null) => {
    setUnidade(u)
    setChecklist(null)
  }

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Nova auditoria por voz"
      icone={<Mic className="size-5" />}
      rodape={
        <Botao
          className="h-12 w-full"
          disabled={!checklist}
          carregando={criar.isPending}
          onClick={() => criar.mutate()}
        >
          Começar a auditoria
          <ChevronRight className="size-4" />
        </Botao>
      }
    >
      <div className="space-y-5">
        <Etapa
          rotulo="Cliente"
          opcoes={clientes.data}
          carregando={clientes.isLoading}
          escolhida={cliente}
          aoEscolher={trocarCliente}
          vazio="Nenhum cliente cadastrado."
        />
        {cliente && (
          <Etapa
            rotulo="Unidade"
            opcoes={unidades.data}
            carregando={unidades.isLoading}
            escolhida={unidade}
            aoEscolher={trocarUnidade}
            detalhe={(u) => u.cidade}
            vazio="Este cliente não tem unidades cadastradas."
          />
        )}
        {unidade && (
          <Etapa
            rotulo="Checklist a aplicar"
            opcoes={checklists.data}
            carregando={checklists.isLoading}
            escolhida={checklist}
            aoEscolher={setChecklist}
            detalhe={(c) => `${c.totalItens} perguntas · ${c.pontosMaximos.toLocaleString('pt-BR')} pts`}
            vazio="Nenhum checklist disponível para este cliente."
          />
        )}
        {checklist && usuario && (
          <div className="rounded-2xl border border-dashed border-border px-4 py-3">
            <div className="rotulo">Auditor</div>
            <div className="mt-1 font-semibold">
              {usuario.nome}
              {usuario.crn && <span className="font-normal text-muted"> · {usuario.crn}</span>}
            </div>
          </div>
        )}
        {criar.error && <MensagemErro erro={criar.error} />}
      </div>
    </Modal>
  )
}
