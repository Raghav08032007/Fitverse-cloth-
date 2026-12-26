import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraState = 'idle' | 'starting' | 'live' | 'denied' | 'unavailable'
/** Why the camera didn't open: permission off, no camera found, or the camera is busy or switched off (Windows). */
export type CameraProblem = 'denied' | 'missing' | 'busy' | 'other' | null

/** Camera that starts only when asked and always stops when the page closes. */
export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [state, setState] = useState<CameraState>('idle')
  const [reason, setReason] = useState<CameraProblem>(null)
  const [facing, setFacing] = useState<'user' | 'environment'>('user')

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setState('idle')
  }, [])

  const start = useCallback(async (mode: 'user' | 'environment' = facing) => {
    if (!navigator.mediaDevices?.getUserMedia) { setReason('other'); setState('unavailable'); return }
    streamRef.current?.getTracks().forEach((t) => t.stop())
    setState('starting')
    const open = (video: MediaTrackConstraints | boolean) => navigator.mediaDevices.getUserMedia({ video, audio: false })
    try {
      let stream: MediaStream
      try {
        stream = await open({ facingMode: mode, width: { ideal: 1280 }, height: { ideal: 1280 } })
      } catch (e) {
        // Some laptop cameras and drivers refuse the size or facing request (or fail once while another
        // tab lets go of them): try once more with no preferences before giving up.
        const name = (e as DOMException)?.name
        if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError') throw e
        stream = await open(true)
      }
      streamRef.current = stream
      setFacing(mode)
      const v = videoRef.current
      if (v) {
        v.srcObject = stream
        await v.play().catch(() => {})
      }
      setReason(null)
      setState('live')
    } catch (e) {
      const name = (e as DOMException)?.name
      const denied = name === 'NotAllowedError' || name === 'SecurityError'
      setReason(denied ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : name === 'NotReadableError' || name === 'AbortError' ? 'busy' : 'other')
      setState(denied ? 'denied' : 'unavailable')
    }
  }, [facing])

  useEffect(() => stop, [stop])

  // No camera found (unplugged, switched off with a key, or disabled): open it by itself the moment one appears.
  useEffect(() => {
    const md = navigator.mediaDevices
    if (state !== 'unavailable' || reason !== 'missing' || !md?.addEventListener) return
    const onChange = async () => {
      const list = await md.enumerateDevices().catch(() => [] as MediaDeviceInfo[])
      if (list.some((d) => d.kind === 'videoinput')) start('user')
    }
    md.addEventListener('devicechange', onChange)
    return () => md.removeEventListener('devicechange', onChange)
  }, [state, reason, start])

  return { videoRef, state, reason, facing, start, stop }
}

/** Grab the current video frame as a JPEG (camera orientation, longest side ≤ 1280 px). */
export function grabFrame(video: HTMLVideoElement, max = 1280): Promise<Blob> {
  const k = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(video.videoWidth * k)
  c.height = Math.round(video.videoHeight * k)
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('capture failed'))), 'image/jpeg', 0.9))
}

/** Speak an instruction, if the person turned the voice guide on. */
export function speak(text: string, lang = 'en-IN', english?: string) {
  if (!('speechSynthesis' in window)) return
  const synth = window.speechSynthesis
  synth.cancel()
  // Tamil and Hindi need a voice for that language (most Android phones have one; some
  // computers don't). Without one, an English voice would mangle the words, so say the
  // English instruction instead; the screen still shows it in the chosen language.
  const voices = synth.getVoices()
  const base = lang.slice(0, 2)
  const voice = voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.slice(0, 2) === base)
  const useEnglish = base !== 'en' && voices.length > 0 && !voice && english
  const u = new SpeechSynthesisUtterance(useEnglish ? english : text)
  u.lang = useEnglish ? 'en-IN' : lang
  if (voice && !useEnglish) u.voice = voice
  u.rate = base === 'en' ? 1.02 : 0.95
  synth.speak(u)
}
