import { useCallback, useEffect, useRef, useState } from 'react'

export type EstadoGravador = 'parado' | 'iniciando' | 'gravando'

/** Duração mínima: toques rápidos no botão não viram áudio. */
const MINIMO_MS = 700

/** Formatos preferidos: webm/opus (Chrome, Edge, Firefox) e mp4 (Safari). O worker aceita os dois. */
function escolherFormato(): { mimeType: string; extensao: string } {
  const candidatos = [
    { mimeType: 'audio/webm;codecs=opus', extensao: '.webm' },
    { mimeType: 'audio/webm', extensao: '.webm' },
    { mimeType: 'audio/mp4', extensao: '.m4a' },
    { mimeType: 'audio/ogg;codecs=opus', extensao: '.ogg' },
  ]
  return candidatos.find((c) => MediaRecorder.isTypeSupported(c.mimeType)) ?? { mimeType: '', extensao: '.webm' }
}

/**
 * Gravação pelo microfone com MediaRecorder, no estilo "segure para gravar":
 * iniciar() no pointerdown, parar() no pointerup. Se o usuário soltar antes do microfone abrir, a gravação é descartada.
 */
export function useGravador(aoConcluir: (arquivo: File) => void) {
  const [estado, setEstado] = useState<EstadoGravador>('parado')
  const [segundos, setSegundos] = useState(0)
  const [erro, setErro] = useState<string | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const inicio = useRef(0)
  const soltouAntes = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const concluir = useRef(aoConcluir)
  concluir.current = aoConcluir

  const liberar = useCallback(() => {
    window.clearInterval(timer.current)
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    recorder.current = null
    setEstado('parado')
    setSegundos(0)
  }, [])

  useEffect(() => liberar, [liberar])

  const iniciar = useCallback(async () => {
    if (recorder.current || estado !== 'parado') return
    setErro(null)
    soltouAntes.current = false
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErro('Este navegador não permite gravar áudio. Use o envio de arquivo.')
      return
    }
    setEstado('iniciando')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setEstado('parado')
      setErro(
        window.isSecureContext
          ? 'Não foi possível acessar o microfone. Verifique a permissão do navegador.'
          : 'O microfone só funciona em https ou localhost.',
      )
      return
    }
    if (soltouAntes.current) {
      liberar()
      setErro('Segure o botão enquanto fala.')
      return
    }

    const { mimeType, extensao } = escolherFormato()
    const rec = new MediaRecorder(stream.current, mimeType ? { mimeType } : undefined)
    const partes: Blob[] = []
    rec.ondataavailable = (e) => e.data.size > 0 && partes.push(e.data)
    rec.onstop = () => {
      const duracao = Date.now() - inicio.current
      const tipo = rec.mimeType || mimeType || 'audio/webm'
      liberar()
      if (duracao < MINIMO_MS) {
        setErro('Áudio muito curto. Segure o botão enquanto fala.')
        return
      }
      const nome = `gravacao-${new Date().toISOString().replace(/[:.]/g, '-')}${extensao}`
      concluir.current(new File(partes, nome, { type: tipo }))
    }
    recorder.current = rec
    inicio.current = Date.now()
    rec.start(250)
    setEstado('gravando')
    timer.current = window.setInterval(() => setSegundos(Math.floor((Date.now() - inicio.current) / 1000)), 250)
  }, [estado, liberar])

  const parar = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop()
    else soltouAntes.current = true
  }, [])

  return { estado, segundos, erro, iniciar, parar, limparErro: () => setErro(null) }
}
