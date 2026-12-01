// Tipos espelhando as respostas da API .NET (api/).

export type Perfil = 'auditor' | 'revisor' | 'admin'
export type StatusItem = 'nao_conforme' | 'parcial' | 'conforme' | 'nao_se_aplica'
export type StatusJob = 'pendente' | 'processando' | 'concluido' | 'erro'
export type StatusAuditoria = 'em_captura' | 'em_revisao' | 'concluida'

export interface Usuario {
  id: number
  nome: string
  email: string
  perfil: Perfil
  crn: string | null
  ativo: boolean
  criadoEm: string
}

export interface Config {
  iaModo: 'mock' | 'worker'
  classificadorPadrao: string
  classificadores: string[]
}

export interface Ref {
  id: string
  nome: string
}

export interface Unidade extends Ref {
  clienteId: string
  cidade: string | null
}

export interface Checklist extends Ref {
  clienteId: string | null
  totalItens: number
  pontosMaximos: number
}

export interface ItemChecklist {
  id: string
  secao: string
  texto: string
  pontos: Partial<Record<StatusItem, number>>
  opcoes: StatusItem[]
  maximo: number
  critico: boolean
  criterio: string | null
}

export interface AuditoriaResumo {
  id: number
  cliente: Ref
  unidade: Ref
  checklist: Ref
  auditor: { id: number; nome: string; crn: string | null }
  status: StatusAuditoria
  criadaEm: string
  validadaEm: string | null
  totalItens: number
  respondidos: number
  processando: number
  revisar: number
  erros: number
  nota: number | null
  obtidos: number
  possiveis: number
}

export interface ListaAuditorias {
  indicadores: { auditorias: number; emCaptura: number; comItensEmAberto: number; notaMedia: number | null }
  auditorias: AuditoriaResumo[]
}

export interface ItemResultado {
  perguntaId: string | null
  status: StatusItem | null
  comentario: string | null
  evidencia: string | null
  confianca: number | null
  revisar: boolean
  motivosRevisao: string[]
  pontos: number | null
}

export interface Job {
  id: number
  audioPath: string
  perguntaId: string | null
  classificador: string
  status: StatusJob
  transcricao: string | null
  resultado: { item: ItemResultado | null; perguntaInformada: boolean; metricas: Record<string, unknown> | null } | null
  erro: string | null
  duracaoSeg: number | null
  criadoEm: string
  atualizadoEm: string
  emAndamento: boolean
  itemEfetivo: string | null
}

export interface SituacaoItem {
  perguntaId: string
  ultimoJob: Job
  jobResposta: number | null
  status: StatusItem | null
  pontos: number | null
  revisar: boolean
  tentativas: number
}

export interface Totais {
  secao: string | null
  obtidos: number
  possiveis: number
  avaliados: number
  naoSeAplica: number
  naoAvaliados: number
  maximo: number
  itens: number
  percentual: number | null
}

export interface Relatorio {
  total: Totais
  secoes: Totais[]
  audios: number
  pendentes: number
  erros: number
  revisar: { jobId: number; perguntaId: string | null; motivos: string[] }[]
}

export interface AuditoriaDetalhe {
  auditoria: AuditoriaResumo
  itens: Record<string, SituacaoItem>
  semItem: Job[]
  jobs: Job[]
  relatorio: Relatorio
}
