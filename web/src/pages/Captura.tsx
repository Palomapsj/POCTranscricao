import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clsx } from 'clsx'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  FileText,
  Loader2,
  Mic,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SeloAuditoria, SeloSituacao } from '../components/Status'
import { Botao, BotaoIcone, Carregando, Cartao, MensagemErro, Modal, Selo, useAvisos } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { compararIds, formatarDataHora, formatarNota, nomeCurtoSecao } from '../lib/formato'
import type { AuditoriaDetalhe, AuditoriaResumo, Config, ItemChecklist, Job, SituacaoItem } from '../lib/tipos'
import { useGravador } from '../lib/useGravador'
import { DetalheItemModal } from './DetalheItemModal'

type Aba = 'todos' | 'faltam' | 'respondidos' | 'revisar'

const CHAVE_CLASSIFICADOR = 'auditoria.classificador'

function lerClassificador(padrao: string) {
  try {
    return localStorage.getItem(CHAVE_CLASSIFICADOR) ?? padrao
  } catch {
    return padrao
  }
}

// ---------- Card de um item ----------

function CardItem({
  item,
  situacao,
  selecionado,
  podeSelecionar,
  aoSelecionar,
  aoVerMais,
}: {
  item: ItemChecklist
  situacao: SituacaoItem | undefined
  selecionado: boolean
  podeSelecionar: boolean
  aoSelecionar: () => void
  aoVerMais: () => void
}) {
  const [criterioAberto, setCriterioAberto] = useState(false)
  return (
    <div
      id={`item-${item.id}`}
      role={podeSelecionar ? 'button' : undefined}
      tabIndex={podeSelecionar ? 0 : undefined}
      aria-pressed={podeSelecionar ? selecionado : undefined}
      onClick={podeSelecionar ? aoSelecionar : undefined}
      onKeyDown={(e) => podeSelecionar && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), aoSelecionar())}
      className={clsx(
        'scroll-mt-40 rounded-2xl border bg-card p-4 transition-all',
        podeSelecionar && 'cursor-pointer hover:border-muted2',
        selecionado ? 'border-accent ring-2 ring-accent/25' : 'border-border',
      )}
    >
      <div className="flex gap-3">
        <span className="w-9 shrink-0 pt-0.5 text-xs font-bold text-muted">{item.id}</span>
        <div className="min-w-0 flex-1 space-y-1.5">
          {item.critico ? (
            <Selo tom="perigo">
              <AlertTriangle className="size-3" />
              Crítico · {item.maximo} pts
            </Selo>
          ) : (
            <span className="text-[11px] font-semibold text-muted2">{item.maximo} pts</span>
          )}
          <p className="text-sm font-medium leading-snug">{item.texto}</p>
          {item.criterio && (
            <div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setCriterioAberto((v) => !v)
                }}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent"
              >
                ver critério
                <ChevronDown className={clsx('size-3.5 transition-transform', criterioAberto && 'rotate-180')} />
              </button>
              {criterioAberto && <p className="mt-1 text-xs leading-relaxed text-muted">{item.criterio}</p>}
            </div>
          )}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3 pl-12">
        {situacao ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              aoVerMais()
            }}
            className="text-xs font-semibold text-text underline underline-offset-2 hover:text-accent"
          >
            ver mais
          </button>
        ) : (
          selecionado && <span className="text-xs font-semibold text-accent">Selecionado para gravar</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {situacao?.pontos != null && !situacao.ultimoJob.emAndamento && (
            <span className="text-xs text-muted">
              {situacao.pontos}/{item.maximo}
            </span>
          )}
          <SeloSituacao situacao={situacao} />
        </div>
      </div>
    </div>
  )
}

// ---------- Botão "segure para gravar" ----------

function BotaoGravar({ aoGravar, desativado }: { aoGravar: (f: File) => void; desativado: boolean }) {
  const { estado, segundos, erro, iniciar, parar } = useGravador(aoGravar)
  const gravando = estado === 'gravando'
  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        disabled={desativado}
        aria-label="Segure para gravar"
        onPointerDown={(e) => {
          e.preventDefault()
          ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
          iniciar()
        }}
        onPointerUp={parar}
        onPointerCancel={parar}
        onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && (e.preventDefault(), iniciar())}
        onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && parar()}
        onContextMenu={(e) => e.preventDefault()}
        className={clsx(
          'flex size-16 touch-none select-none items-center justify-center rounded-full text-on-accent transition-transform sm:size-[72px]',
          'bg-accent shadow-lg shadow-accent/30 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent',
          'disabled:cursor-not-allowed disabled:opacity-40',
          gravando && 'gravando scale-110',
        )}
      >
        {estado === 'iniciando' ? <Loader2 className="size-7 animate-spin" /> : <Mic className="size-7" />}
      </button>
      <span className={clsx('text-xs font-semibold', erro ? 'text-accent' : gravando ? 'text-accent' : 'text-text')}>
        {gravando
          ? `Gravando… 0:${String(segundos).padStart(2, '0')} · solte para enviar`
          : erro ?? 'Segure para gravar'}
      </span>
    </div>
  )
}

// ---------- Página ----------

export function Captura() {
  const { id } = useParams()
  const { usuario } = useAuth()
  const navegar = useNavigate()
  const avisar = useAvisos()
  const queryClient = useQueryClient()
  const arquivoRef = useRef<HTMLInputElement>(null)

  const [aba, setAba] = useState<Aba>('todos')
  const [secao, setSecao] = useState<string | null>(null)
  const [selecionado, setSelecionado] = useState<string | null>(null)
  const [detalhe, setDetalhe] = useState<{ itemId: string | null; jobs: Job[] } | null>(null)
  const [confirmar, setConfirmar] = useState<'validar' | 'excluir' | null>(null)

  const config = useQuery({ queryKey: ['config'], queryFn: () => api.get<Config>('/config'), staleTime: Infinity })
  const [classificador, setClassificador] = useState<string | null>(null)
  const classificadorAtual = classificador ?? lerClassificador(config.data?.classificadorPadrao ?? 'ollama')

  const consulta = useQuery({
    queryKey: ['auditoria', id],
    queryFn: () => api.get<AuditoriaDetalhe>(`/auditorias/${id}`),
    refetchInterval: (q) => (q.state.data?.jobs.some((j) => j.emAndamento) ? 2000 : false),
  })
  const checklistId = consulta.data?.auditoria.checklist.id
  const itensQ = useQuery({
    queryKey: ['checklist-itens', checklistId],
    queryFn: () => api.get<ItemChecklist[]>(`/checklists/${checklistId}/itens`),
    enabled: !!checklistId,
    staleTime: Infinity,
  })

  const dados = consulta.data
  const itens = useMemo(() => itensQ.data ?? [], [itensQ.data])
  const situacoes = useMemo(() => dados?.itens ?? {}, [dados?.itens])
  const a = dados?.auditoria
  const podeEditar =
    !!a && !!usuario && a.status === 'em_captura' && (a.auditor.id === usuario.id || usuario.perfil === 'admin')

  const secoes = useMemo(() => [...new Set(itens.map((i) => i.secao))], [itens])
  const contagem = useMemo(() => {
    const respondidos = itens.filter((i) => situacoes[i.id]).length
    const revisar = itens.filter((i) => situacoes[i.id]?.revisar).length
    return { respondidos, faltam: itens.length - respondidos, revisar }
  }, [itens, situacoes])

  const visiveis = useMemo(
    () =>
      itens.filter((i) => {
        if (secao && i.secao !== secao) return false
        const s = situacoes[i.id]
        if (aba === 'faltam') return !s
        if (aba === 'respondidos') return !!s
        if (aba === 'revisar') return !!s?.revisar
        return true
      }),
    [itens, situacoes, secao, aba],
  )
  const agrupados = useMemo(() => {
    const mapa = new Map<string, ItemChecklist[]>()
    for (const i of visiveis) mapa.set(i.secao, [...(mapa.get(i.secao) ?? []), i])
    return [...mapa.entries()]
  }, [visiveis])

  const itemSelecionado = itens.find((i) => i.id === selecionado) ?? null

  /** Depois de gravar, seleciona o próximo item ainda sem áudio (na ordem do checklist) e rola até ele. */
  const avancar = useCallback(
    (atual: string) => {
      const ordem = [...itens].sort((x, y) => compararIds(x.id, y.id))
      const idx = ordem.findIndex((i) => i.id === atual)
      const proximo = [...ordem.slice(idx + 1), ...ordem.slice(0, idx)].find(
        (i) => !situacoes[i.id] && i.id !== atual && (!secao || i.secao === secao),
      )
      setSelecionado(proximo?.id ?? null)
      if (proximo)
        requestAnimationFrame(() =>
          document.getElementById(`item-${proximo.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
        )
    },
    [itens, situacoes, secao],
  )

  const enviar = useMutation({
    mutationFn: ({ arquivo, perguntaId }: { arquivo: File; perguntaId: string | null }) => {
      const form = new FormData()
      form.append('audio', arquivo)
      if (perguntaId) form.append('perguntaId', perguntaId)
      form.append('classificador', classificadorAtual)
      return api.post<Job>(`/auditorias/${id}/audios`, form)
    },
    onSuccess: (_job, { perguntaId }) => {
      avisar(perguntaId ? `Áudio enviado para o item ${perguntaId}.` : 'Áudio enviado. A IA vai identificar o item.')
      if (perguntaId) avancar(perguntaId)
      queryClient.invalidateQueries({ queryKey: ['auditoria', id] })
      queryClient.invalidateQueries({ queryKey: ['auditorias'] })
    },
    onError: (e) => avisar(e.message, 'perigo'),
  })

  const aoGravar = useCallback(
    (arquivo: File) => enviar.mutate({ arquivo, perguntaId: selecionado }),
    [enviar, selecionado],
  )

  const validar = useMutation({
    mutationFn: () => api.post<AuditoriaResumo>(`/auditorias/${id}/validar`),
    onSuccess: (r) => {
      avisar(r.status === 'concluida' ? 'Auditoria concluída.' : 'Auditoria validada e enviada para revisão.')
      queryClient.invalidateQueries({ queryKey: ['auditorias'] })
      queryClient.invalidateQueries({ queryKey: ['auditoria', id] })
      navegar(`/auditorias/${id}/relatorio`)
    },
  })

  const excluir = useMutation({
    mutationFn: () => api.delete(`/auditorias/${id}`),
    onSuccess: () => {
      avisar('Auditoria excluída.')
      queryClient.invalidateQueries({ queryKey: ['auditorias'] })
      navegar('/')
    },
  })

  if (consulta.error) return <MensagemErro erro={consulta.error} />
  if (!dados || !a || itensQ.isLoading) return <Carregando />

  const jobsDoItem = (itemId: string) => dados.jobs.filter((j) => j.itemEfetivo === itemId)
  const processando = dados.jobs.filter((j) => j.emAndamento).length
  const progresso = itens.length ? Math.round((100 * contagem.respondidos) / itens.length) : 0

  return (
    <div className="space-y-4 pb-4">
      {/* Cabeçalho */}
      <div className="flex items-start gap-3">
        <BotaoIcone rotulo="Voltar" onClick={() => navegar('/')}>
          <ArrowLeft className="size-4" />
        </BotaoIcone>
        <div className="min-w-0 flex-1">
          <h1 className="titulo truncate text-xl sm:text-2xl">{a.unidade.nome}</h1>
          <p className="truncate text-xs text-muted sm:text-sm">
            {a.checklist.nome} · {a.auditor.nome}
            {a.auditor.crn && ` (${a.auditor.crn})`} · {formatarDataHora(a.criadaEm)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden sm:inline-flex">
            <SeloAuditoria status={a.status} />
          </span>
          <Link
            to={`/auditorias/${id}/relatorio`}
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-semibold hover:bg-card2"
          >
            <FileText className="size-4" />
            <span className="hidden sm:inline">Relatório</span>
          </Link>
        </div>
      </div>

      {/* Progresso */}
      <Cartao className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          <span>
            <strong>{contagem.respondidos}</strong>
            <span className="text-muted">/{itens.length} itens</span>
          </span>
          <span className="text-muted">
            Nota parcial <strong className="text-text">{formatarNota(dados.relatorio.total.percentual)}</strong>
          </span>
          {processando > 0 && (
            <span className="inline-flex items-center gap-1.5 text-info">
              <Loader2 className="size-3.5 animate-spin" /> {processando} processando
            </span>
          )}
          {config.data?.iaModo === 'mock' && (
            <Selo tom="aviso" className="ml-auto">
              <Sparkles className="size-3" /> IA simulada (modo mock)
            </Selo>
          )}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-card2">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${progresso}%` }} />
        </div>
      </Cartao>

      {/* Seções e filtros */}
      <div className="sticky top-16 z-20 -mx-4 space-y-2 bg-bg/90 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="sem-scrollbar flex gap-2 overflow-x-auto">
          {[null, ...secoes].map((s) => (
            <button
              key={s ?? 'todas'}
              type="button"
              onClick={() => setSecao(s)}
              className={clsx(
                'whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition-colors',
                secao === s ? 'bg-accent text-on-accent' : 'bg-card2 text-muted hover:text-text',
              )}
            >
              {s ? `${s.split('.')[0]}. ${nomeCurtoSecao(s)}` : 'Todas as seções'}
            </button>
          ))}
        </div>
        <div className="flex gap-4 border-b border-border text-sm">
          {(
            [
              ['todos', 'Todos'],
              ['faltam', `Faltam ${contagem.faltam}`],
              ['respondidos', `Respondidos ${contagem.respondidos}`],
              ['revisar', `Revisar ${contagem.revisar}`],
            ] as [Aba, string][]
          ).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              onClick={() => setAba(valor)}
              className={clsx(
                '-mb-px whitespace-nowrap border-b-2 pb-2 font-semibold transition-colors',
                aba === valor ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text',
              )}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </div>

      {/* Áudios ainda sem item (IA identificando, ou fala que não corresponde a nenhum item) */}
      {dados.semItem.length > 0 && (
        <Cartao className="border-warning/40 px-4 py-3">
          <div className="rotulo mb-2">Áudios sem item definido</div>
          <ul className="space-y-1.5">
            {dados.semItem.map((j) => (
              <li key={j.id} className="flex items-center gap-3 text-sm">
                {j.emAndamento ? (
                  <Loader2 className="size-4 animate-spin text-info" />
                ) : (
                  <AlertTriangle className="size-4 text-warning" />
                )}
                <span className="flex-1">
                  Áudio #{j.id} ·{' '}
                  {j.emAndamento
                    ? 'a IA está identificando o item…'
                    : j.status === 'erro'
                      ? 'erro no processamento'
                      : 'não corresponde a nenhum item'}
                </span>
                {!j.emAndamento && (
                  <button
                    type="button"
                    onClick={() => setDetalhe({ itemId: null, jobs: [j] })}
                    className="text-xs font-semibold underline underline-offset-2"
                  >
                    ver mais
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {/* Itens agrupados por seção */}
      {agrupados.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted">Nenhum item neste filtro.</p>
      ) : (
        agrupados.map(([nomeSecao, lista]) => (
          <section key={nomeSecao} className="space-y-2.5">
            <div className="flex items-center gap-3 pt-2">
              <h2 className="titulo text-sm">{nomeSecao}</h2>
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted">{lista.length} itens</span>
            </div>
            {lista.map((item) => (
              <CardItem
                key={item.id}
                item={item}
                situacao={situacoes[item.id]}
                selecionado={selecionado === item.id}
                podeSelecionar={podeEditar}
                aoSelecionar={() => setSelecionado((s) => (s === item.id ? null : item.id))}
                aoVerMais={() => setDetalhe({ itemId: item.id, jobs: jobsDoItem(item.id) })}
              />
            ))}
          </section>
        ))
      )}

      {/* Barra de gravação */}
      {podeEditar ? (
        <div className="nao-imprimir sticky bottom-0 z-20 -mx-4 border-t border-border bg-card/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:px-6">
          <p className="mb-2 truncate text-center text-xs text-muted">
            {itemSelecionado ? (
              <>
                Gravando para o item <strong className="text-text">{itemSelecionado.id}</strong> ·{' '}
                {itemSelecionado.texto}
              </>
            ) : (
              'Nenhum item selecionado: a IA vai identificar o item pela fala'
            )}
          </p>
          <div className="flex items-center gap-3">
            <Botao variante="secundario" onClick={() => setConfirmar('validar')} className="shrink-0">
              <CheckCircle2 className="size-4" />
              <span className="hidden sm:inline">Validar</span>
            </Botao>
            <div className="flex flex-1 items-start justify-center gap-4">
              <BotaoGravar aoGravar={aoGravar} desativado={enviar.isPending} />
              <BotaoIcone
                rotulo="Enviar arquivo de áudio"
                className="mt-3 size-11 rounded-full"
                disabled={enviar.isPending}
                onClick={() => arquivoRef.current?.click()}
              >
                {enviar.isPending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              </BotaoIcone>
              <input
                ref={arquivoRef}
                type="file"
                accept="audio/*,.webm,.ogg,.m4a,.mp3,.wav,.flac,.aac,.opus"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) aoGravar(f)
                  e.target.value = ''
                }}
              />
            </div>
            <BotaoIcone rotulo="Excluir auditoria" onClick={() => setConfirmar('excluir')} className="shrink-0">
              <Trash2 className="size-4" />
            </BotaoIcone>
          </div>
        </div>
      ) : (
        <Cartao className="px-4 py-3 text-center text-sm text-muted">
          {a.status === 'em_captura'
            ? 'Somente o auditor responsável pode gravar nesta auditoria.'
            : `Auditoria validada em ${formatarDataHora(a.validadaEm)}. Não é possível gravar novos áudios.`}
        </Cartao>
      )}

      {/* Escolha do classificador (só quando a IA é real) */}
      {podeEditar && config.data?.iaModo === 'worker' && (
        <div className="flex items-center justify-center gap-2 text-xs text-muted">
          Classificador:
          {config.data.classificadores.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setClassificador(c)
                try {
                  localStorage.setItem(CHAVE_CLASSIFICADOR, c)
                } catch {
                  /* sem storage */
                }
              }}
              className={clsx(
                'rounded-lg px-2.5 py-1 font-semibold capitalize',
                classificadorAtual === c ? 'bg-accent text-on-accent' : 'bg-card2 hover:text-text',
              )}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      <DetalheItemModal
        aberto={!!detalhe}
        aoFechar={() => setDetalhe(null)}
        item={detalhe?.itemId ? (itens.find((i) => i.id === detalhe.itemId) ?? null) : null}
        jobs={detalhe ? (detalhe.itemId ? jobsDoItem(detalhe.itemId) : detalhe.jobs) : []}
        aoRegravar={
          podeEditar && detalhe?.itemId
            ? () => {
                setSelecionado(detalhe.itemId)
                setDetalhe(null)
              }
            : undefined
        }
      />

      <Modal
        aberto={confirmar === 'validar'}
        aoFechar={() => setConfirmar(null)}
        titulo="Validar auditoria?"
        icone={<CheckCircle2 className="size-5" />}
        rodape={
          <div className="flex justify-end gap-2">
            <Botao variante="fantasma" onClick={() => setConfirmar(null)}>
              Cancelar
            </Botao>
            <Botao carregando={validar.isPending} onClick={() => validar.mutate()}>
              Validar
            </Botao>
          </div>
        }
      >
        <div className="space-y-3 text-sm">
          <p>Depois de validar, não é possível gravar novos áudios nesta auditoria.</p>
          <ul className="space-y-1 text-muted">
            <li>
              Itens respondidos: <strong className="text-text">{contagem.respondidos}</strong> de {itens.length}
            </li>
            <li>
              Não avaliados (ficam fora da nota): <strong className="text-text">{contagem.faltam}</strong>
            </li>
            <li>
              Precisam de revisão: <strong className="text-text">{dados.relatorio.revisar.length}</strong>
              {dados.relatorio.revisar.length > 0 && ' (a auditoria vai para "Em revisão")'}
            </li>
            <li>
              Nota atual: <strong className="text-text">{formatarNota(dados.relatorio.total.percentual)}</strong>
            </li>
          </ul>
          {processando > 0 && (
            <p className="text-warning">Ainda há {processando} áudio(s) processando. Aguarde para validar.</p>
          )}
          {validar.error && <MensagemErro erro={validar.error} />}
        </div>
      </Modal>

      <Modal
        aberto={confirmar === 'excluir'}
        aoFechar={() => setConfirmar(null)}
        titulo="Excluir auditoria?"
        icone={<Trash2 className="size-5" />}
        rodape={
          <div className="flex justify-end gap-2">
            <Botao variante="fantasma" onClick={() => setConfirmar(null)}>
              Cancelar
            </Botao>
            <Botao carregando={excluir.isPending} onClick={() => excluir.mutate()}>
              Excluir
            </Botao>
          </div>
        }
      >
        <p className="text-sm">
          A auditoria de <strong>{a.unidade.nome}</strong> e o resultado dos {dados.jobs.length} áudio(s) gravados
          saem da lista. Essa ação não pode ser desfeita.
        </p>
        {excluir.error && <div className="mt-3"><MensagemErro erro={excluir.error} /></div>}
      </Modal>
    </div>
  )
}
