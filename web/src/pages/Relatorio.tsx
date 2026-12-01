import { useQuery } from '@tanstack/react-query'
import { clsx } from 'clsx'
import { AlertTriangle, ArrowLeft, ChevronDown, Printer } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { PilulaNota, SeloAuditoria, SeloStatusItem } from '../components/Status'
import { Botao, BotaoIcone, Carregando, Cartao, MensagemErro } from '../components/ui'
import { api } from '../lib/api'
import { formatarDataHora, formatarNota, formatarNumero } from '../lib/formato'
import type { AuditoriaDetalhe, ItemChecklist } from '../lib/tipos'

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string | number; detalhe?: string }) {
  return (
    <div>
      <div className="rotulo">{rotulo}</div>
      <div className="titulo mt-1 text-2xl">{valor}</div>
      {detalhe && <div className="text-xs text-muted">{detalhe}</div>}
    </div>
  )
}

export function RelatorioPagina() {
  const { id } = useParams()
  const navegar = useNavigate()
  const [naoAvaliadosAberto, setNaoAvaliadosAberto] = useState(false)

  const consulta = useQuery({
    queryKey: ['auditoria', id],
    queryFn: () => api.get<AuditoriaDetalhe>(`/auditorias/${id}`),
    refetchInterval: (q) => (q.state.data?.jobs.some((j) => j.emAndamento) ? 3000 : false),
  })
  const checklistId = consulta.data?.auditoria.checklist.id
  const itensQ = useQuery({
    queryKey: ['checklist-itens', checklistId],
    queryFn: () => api.get<ItemChecklist[]>(`/checklists/${checklistId}/itens`),
    enabled: !!checklistId,
    staleTime: Infinity,
  })

  if (consulta.error) return <MensagemErro erro={consulta.error} />
  const dados = consulta.data
  const itens = itensQ.data
  if (!dados || !itens) return <Carregando />

  const { auditoria: a, relatorio: r } = dados
  const t = r.total
  const porId = new Map(itens.map((i) => [i.id, i]))
  const respondidos = itens.filter((i) => dados.itens[i.id]?.status)
  const naoAvaliados = itens.filter((i) => !dados.itens[i.id]?.status)
  const pct = t.percentual ?? 0

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <BotaoIcone rotulo="Voltar para a captura" className="nao-imprimir" onClick={() => navegar(`/auditorias/${id}`)}>
          <ArrowLeft className="size-4" />
        </BotaoIcone>
        <div className="min-w-0 flex-1">
          <div className="rotulo">Relatório da auditoria</div>
          <h1 className="titulo truncate text-xl sm:text-2xl">{a.unidade.nome}</h1>
          <p className="text-xs text-muted sm:text-sm">
            {a.cliente.nome} · {a.checklist.nome}
          </p>
          <p className="text-xs text-muted sm:text-sm">
            {a.auditor.nome}
            {a.auditor.crn && ` (${a.auditor.crn})`} · criada em {formatarDataHora(a.criadaEm)}
            {a.validadaEm && ` · validada em ${formatarDataHora(a.validadaEm)}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <SeloAuditoria status={a.status} />
          <Botao variante="secundario" className="nao-imprimir hidden sm:inline-flex" onClick={() => window.print()}>
            <Printer className="size-4" />
            Imprimir
          </Botao>
        </div>
      </div>

      {r.pendentes > 0 && (
        <p className="rounded-xl border border-info/40 bg-info-soft px-4 py-2.5 text-sm">
          {r.pendentes} áudio(s) ainda processando: a nota pode mudar.
        </p>
      )}

      {/* Nota */}
      <Cartao className="grid gap-6 p-5 sm:grid-cols-[auto_1fr] sm:items-center sm:p-6">
        <div className="flex items-center gap-5">
          <div
            className="relative flex size-32 items-center justify-center rounded-full"
            style={{ background: `conic-gradient(var(--accent) ${pct * 3.6}deg, var(--card2) 0deg)` }}
            role="img"
            aria-label={`Nota ${formatarNota(t.percentual)}`}
          >
            <div className="flex size-[104px] flex-col items-center justify-center rounded-full bg-card">
              <span className="titulo text-3xl">{formatarNota(t.percentual)}</span>
              <span className="text-[11px] text-muted">nota</span>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
          <Numero
            rotulo="Pontos"
            valor={`${formatarNumero(t.obtidos)} / ${formatarNumero(t.possiveis)}`}
            detalhe={`máximo do checklist: ${formatarNumero(t.maximo)}`}
          />
          <Numero rotulo="Avaliados" valor={t.avaliados} detalhe={`de ${t.itens} itens`} />
          <Numero rotulo="Não se aplica" valor={t.naoSeAplica} detalhe="fora do total possível" />
          <Numero rotulo="Não avaliados" valor={t.naoAvaliados} detalhe="sem áudio, fora da nota" />
        </div>
      </Cartao>

      {/* Revisão */}
      {r.revisar.length > 0 && (
        <Cartao className="border-warning/40 p-5">
          <h2 className="titulo mb-3 flex items-center gap-2 text-base">
            <AlertTriangle className="size-4 text-warning" /> Precisam de revisão ({r.revisar.length})
          </h2>
          <ul className="space-y-2 text-sm">
            {r.revisar.map((x) => (
              <li key={x.jobId} className="flex gap-3">
                <span className="w-12 shrink-0 font-semibold">{x.perguntaId ?? '?'}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {x.perguntaId ? porId.get(x.perguntaId)?.texto : `Áudio #${x.jobId} sem item`}
                  </span>
                  <span className="text-xs text-muted">{x.motivos.join('; ')}</span>
                </span>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {/* Seções */}
      <Cartao className="overflow-hidden">
        <h2 className="titulo border-b border-border px-5 py-3 text-base">Nota por seção</h2>
        <ul className="divide-y divide-border">
          {r.secoes.map((s) => (
            <li key={s.secao} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 px-5 py-3">
              <span className="min-w-0 truncate text-sm font-medium">{s.secao}</span>
              <span className="flex items-center gap-3 text-xs text-muted">
                <span className="hidden sm:inline">
                  {s.avaliados}/{s.itens} itens
                </span>
                <span className="w-20 text-right">
                  {s.obtidos}/{s.possiveis} pts
                </span>
                <PilulaNota nota={s.percentual} />
              </span>
              <div className="col-span-2 h-1.5 overflow-hidden rounded-full bg-card2">
                <div
                  className={clsx('h-full rounded-full', s.percentual == null ? 'bg-muted2' : 'bg-accent')}
                  style={{ width: `${s.avaliados === 0 ? 0 : (s.percentual ?? 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      </Cartao>

      {/* Itens respondidos */}
      <Cartao className="overflow-hidden">
        <h2 className="titulo border-b border-border px-5 py-3 text-base">Itens avaliados ({respondidos.length})</h2>
        {respondidos.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">Nenhum item avaliado ainda.</p>
        ) : (
          <ul className="divide-y divide-border">
            {respondidos.map((i) => {
              const s = dados.itens[i.id]
              const comentario = s.ultimoJob.resultado?.item?.comentario
              return (
                <li key={i.id} className="flex gap-3 px-5 py-3 text-sm">
                  <span className="w-10 shrink-0 font-semibold text-muted">{i.id}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{i.texto}</p>
                    {comentario && <p className="mt-0.5 text-xs text-muted">{comentario}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <SeloStatusItem status={s.status!} />
                    <span className="text-xs text-muted">
                      {s.status === 'nao_se_aplica' ? 'fora da nota' : `${s.pontos ?? 0}/${i.maximo} pts`}
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Cartao>

      {/* Não avaliados */}
      {naoAvaliados.length > 0 && (
        <Cartao className="overflow-hidden">
          <button
            type="button"
            onClick={() => setNaoAvaliadosAberto((v) => !v)}
            className="flex w-full items-center gap-2 px-5 py-3 text-left"
          >
            <h2 className="titulo flex-1 text-base">Não avaliados ({naoAvaliados.length})</h2>
            <ChevronDown className={clsx('size-4 transition-transform', naoAvaliadosAberto && 'rotate-180')} />
          </button>
          {naoAvaliadosAberto && (
            <ul className="divide-y divide-border border-t border-border">
              {naoAvaliados.map((i) => (
                <li key={i.id} className="flex gap-3 px-5 py-2.5 text-sm">
                  <span className="w-10 shrink-0 font-semibold text-muted">{i.id}</span>
                  <span className="text-muted">{i.texto}</span>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      )}
    </div>
  )
}
