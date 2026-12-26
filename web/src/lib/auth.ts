import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type User } from './api'
import { useLangStore } from './i18n'
import { forgetOfflineCopy } from './pwa'

export function useMe() {
  return useQuery<User | null>({
    queryKey: ['me'],
    queryFn: async () => (await api.session()).user,
    staleTime: 60_000,
    retry: false,
  })
}

function useSetMe() {
  const qc = useQueryClient()
  return (user: User | null) => qc.setQueryData(['me'], user)
}

export function useSignup() {
  const setMe = useSetMe()
  return useMutation({
    // the language they signed up in, when they picked it or it isn't the English default
    mutationFn: (body: Parameters<typeof api.signup>[0]) => {
      const { lang, chosen } = useLangStore.getState()
      return api.signup({ ...body, language: chosen || lang !== 'en' ? lang : undefined })
    },
    onSuccess: (d) => setMe(d.user),
  })
}

export function useLogin() {
  const setMe = useSetMe()
  return useMutation({ mutationFn: api.login, onSuccess: (d) => setMe(d.user) })
}

/**
 * Signing out or deleting must navigate *before* the user is cleared, otherwise the
 * signed-in page's guard redirects first. `then` runs the navigation (async in a data
 * router, so it is awaited), then we clear.
 */
export function useLogout(everywhere = false, then?: () => void | Promise<void>) {
  const setMe = useSetMe()
  return useMutation({ mutationFn: everywhere ? api.logoutAll : api.logout, onSuccess: async () => { await forgetOfflineCopy(); await then?.(); setMe(null) } })
}

export function useUpdateMe() {
  const setMe = useSetMe()
  return useMutation({ mutationFn: api.updateMe, onSuccess: (d) => setMe(d.user) })
}

export function useDeleteMe(then?: () => void | Promise<void>) {
  const setMe = useSetMe()
  return useMutation({ mutationFn: api.deleteMe, onSuccess: async () => { await forgetOfflineCopy(); await then?.(); setMe(null) } })
}

export function firstName(user: User | null | undefined) {
  return user?.name.split(' ')[0] ?? ''
}
