import { useQuery } from '@tanstack/react-query'
import { getFeatures } from './api'

/** Optional server features (GPU try-on, 3D body, email). Hidden until the server says it has them. */
export function useFeatures() {
  const q = useQuery({ queryKey: ['features'], queryFn: getFeatures, staleTime: 10 * 60_000, retry: 1 })
  return q.data ?? { realisticTryOn: false, body3d: false, email: false }
}
