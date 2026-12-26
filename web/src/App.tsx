import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, useRef, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from 'react-router'
import { Layout } from './components/Layout'
import { RingsLoader } from './components/RingsLoader'
import { ToastProvider } from './components/Toast'
import { useMe } from './lib/auth'
import { WordingLoader } from './components/WordingReview'
import { useCommon } from './lib/i18n'
import Landing from './pages/Landing'

const Join = lazy(() => import('./pages/Join'))
const SignIn = lazy(() => import('./pages/SignIn'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const ForgotPassword = lazy(() => import('./pages/ResetPassword').then((m) => ({ default: m.ForgotPassword })))
const Studio = lazy(() => import('./pages/Studio'))
const Settings = lazy(() => import('./pages/Settings'))
const NotFound = lazy(() => import('./pages/NotFound'))
const BodyScan = lazy(() => import('./pages/BodyScan'))
const Measurements = lazy(() => import('./pages/Measurements'))
const TrialRoom = lazy(() => import('./pages/TrialRoom'))
const ProductPage = lazy(() => import('./pages/ProductPage'))
const TagRedirect = lazy(() => import('./pages/ProductPage').then((m) => ({ default: m.TagRedirect })))
const BrandHub = lazy(() => import('./pages/brand/BrandHub'))
const ProductEditor = lazy(() => import('./pages/brand/ProductEditor'))
const TagSheet = lazy(() => import('./pages/brand/TagSheet'))
const LensPage = lazy(() => import('./pages/LensPage'))
const WooGuide = lazy(() => import('./pages/WooGuide'))
const PlaceProductPage = lazy(() => import('./pages/PlaceProductPage'))
const RoomPlanner = lazy(() => import('./pages/RoomPlanner'))
const MeasurementCard = lazy(() => import('./pages/MeasurementCard'))
const Wardrobe = lazy(() => import('./pages/Wardrobe'))
const Occasions = lazy(() => import('./pages/Occasions'))
const OccasionDetail = lazy(() => import('./pages/Occasions').then((m) => ({ default: m.OccasionDetail })))
const Boards = lazy(() => import('./pages/FamilyBoard'))
const BoardPage = lazy(() => import('./pages/FamilyBoard').then((m) => ({ default: m.BoardPage })))
const StylePage = lazy(() => import('./pages/StylePage'))
const CompleteLook = lazy(() => import('./pages/CompleteLook'))
const MyDesigns = lazy(() => import('./pages/MyDesigns'))
const DesignStudio = lazy(() => import('./pages/DesignStudio'))
const SpecSheet = lazy(() => import('./pages/SpecSheet'))
const TrendBoard = lazy(() => import('./pages/TrendBoard'))
const Tailors = lazy(() => import('./pages/Tailors'))
const TailorProfile = lazy(() => import('./pages/TailorProfile'))
const TailorDesk = lazy(() => import('./pages/TailorDesk'))
const MyOrders = lazy(() => import('./pages/Orders'))
const OrderPage = lazy(() => import('./pages/Orders').then((m) => ({ default: m.OrderPage })))
const BulkFitting = lazy(() => import('./pages/BulkFitting'))
const BulkGroupPage = lazy(() => import('./pages/BulkFitting').then((m) => ({ default: m.BulkGroupPage })))
const BulkJoin = lazy(() => import('./pages/BulkJoin'))
const CreatorShop = lazy(() => import('./pages/CreatorShop'))
const Requests = lazy(() => import('./pages/Requests'))
const MakerNetwork = lazy(() => import('./pages/brand/MakerNetwork'))
const FitIdConsent = lazy(() => import('./pages/FitId'))
const FitIdDone = lazy(() => import('./pages/FitId').then((m) => ({ default: m.FitIdDone })))
const SizeReport = lazy(() => import('./pages/SizeReport'))
const Legal = lazy(() => import('./pages/Legal'))
const MyFitId = lazy(() => import('./pages/FitId').then((m) => ({ default: m.MyFitId })))
const MySizes = lazy(() => import('./pages/MySizes'))
const InvoicePage = lazy(() => import('./pages/Invoice'))
const Admin = lazy(() => import('./pages/Admin'))
const DevRazorpay = lazy(() => import('./pages/DevRazorpay'))
const DevShopify = lazy(() => import('./pages/DevShopify'))
const ForBrands = lazy(() => import('./pages/ForBrands'))

function FullLoader() {
  const c = useCommon()
  return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label={c('loading')} /></div>
}

/** Signed-in pages: sends visitors to sign in, then back where they were going. */
function RequireUser({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe()
  const location = useLocation()
  if (isLoading) return <FullLoader />
  if (!me) {
    // While a signed-in page plays its exit animation after sign-out or deletion, its
    // frozen route context still reports the old location. The browser's real path says
    // whether this page is still current; if not, render nothing and let it leave.
    if (!/^\/(studio|brand|fitid|admin|dev)/.test(window.location.pathname)) return null
    return <Navigate to="/signin" replace state={{ from: location.pathname + location.search }} />
  }
  return <>{children}</>
}

/**
 * Sign-in and sign-up pages: someone already signed in when the page opens goes straight
 * to the studio. Signing in *on* the page is left to the page, which navigates itself.
 */
function GuestOnly({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe()
  const signedInOnArrival = useRef<boolean | null>(null)
  if (isLoading) return <FullLoader />
  if (signedInOnArrival.current === null) signedInOnArrival.current = !!me
  if (signedInOnArrival.current) return <Navigate to="/studio" replace />
  return <>{children}</>
}

/** The widget pop-up renders on its own, without the site's navigation. */
function ToastFree({ children }: { children: ReactNode }) {
  return <main id="main"><WordingLoader />{children}</main>
}

const page = (el: ReactNode) => <Suspense fallback={<FullLoader />}>{el}</Suspense>

const router = createBrowserRouter([
  { path: '/fit/:brand/:sku', element: <ToastFree>{page(<ProductPage popup />)}</ToastFree> },
  { path: '/fitid/done', element: page(<FitIdDone />) },
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Landing /> },
      { path: '/join', element: page(<GuestOnly><Join /></GuestOnly>) },
      { path: '/signin', element: page(<GuestOnly><SignIn /></GuestOnly>) },
      { path: '/forgot-password', element: page(<GuestOnly><ForgotPassword /></GuestOnly>) },
      { path: '/reset-password', element: page(<ResetPassword />) },
      { path: '/studio', element: page(<RequireUser><Studio /></RequireUser>) },
      { path: '/studio/settings', element: page(<RequireUser><Settings /></RequireUser>) },
      { path: '/studio/scan', element: page(<RequireUser><BodyScan /></RequireUser>) },
      { path: '/studio/measurements', element: page(<RequireUser><Measurements /></RequireUser>) },
      { path: '/studio/measurements/card', element: page(<RequireUser><MeasurementCard /></RequireUser>) },
      { path: '/studio/wardrobe', element: page(<RequireUser><Wardrobe /></RequireUser>) },
      { path: '/studio/occasions', element: page(<RequireUser><Occasions /></RequireUser>) },
      { path: '/studio/occasions/:id', element: page(<RequireUser><OccasionDetail /></RequireUser>) },
      { path: '/studio/boards', element: page(<RequireUser><Boards /></RequireUser>) },
      { path: '/studio/style', element: page(<RequireUser><StylePage /></RequireUser>) },
      { path: '/studio/looks', element: page(<RequireUser><CompleteLook /></RequireUser>) },
      { path: '/studio/designs', element: page(<RequireUser><MyDesigns /></RequireUser>) },
      { path: '/studio/designs/new', element: page(<RequireUser><DesignStudio key="new" /></RequireUser>) },
      { path: '/studio/designs/:id', element: page(<RequireUser><DesignStudio /></RequireUser>) },
      { path: '/studio/designs/:id/spec', element: page(<RequireUser><SpecSheet /></RequireUser>) },
      { path: '/trends', element: page(<TrendBoard />) },
      { path: '/tailors', element: page(<Tailors />) },
      { path: '/tailors/:slug', element: page(<TailorProfile />) },
      { path: '/studio/tailor', element: page(<RequireUser><TailorDesk /></RequireUser>) },
      { path: '/studio/orders', element: page(<RequireUser><MyOrders /></RequireUser>) },
      { path: '/studio/orders/:code', element: page(<RequireUser><OrderPage /></RequireUser>) },
      { path: '/studio/bulk', element: page(<RequireUser><BulkFitting /></RequireUser>) },
      { path: '/studio/bulk/:id', element: page(<RequireUser><BulkGroupPage /></RequireUser>) },
      { path: '/size/:code', element: page(<BulkJoin />) },
      { path: '/shop', element: page(<CreatorShop />) },
      { path: '/studio/requests', element: page(<RequireUser><Requests /></RequireUser>) },
      { path: '/brand/maker', element: page(<RequireUser><MakerNetwork /></RequireUser>) },
      { path: '/fitid/authorize', element: page(<RequireUser><FitIdConsent /></RequireUser>) },
      { path: '/studio/fit-id', element: page(<RequireUser><MyFitId /></RequireUser>) },
      { path: '/studio/sizes', element: page(<RequireUser><MySizes /></RequireUser>) },
      { path: '/size-report', element: page(<SizeReport />) },
      { path: '/privacy', element: page(<Legal doc="privacy" />) },
      { path: '/terms', element: page(<Legal doc="terms" />) },
      { path: '/b/:token', element: page(<BoardPage />) },
      { path: '/trial-room', element: page(<TrialRoom />) },
      { path: '/p/:brand/:sku', element: page(<ProductPage />) },
      { path: '/t/:code', element: page(<TagRedirect />) },
      { path: '/lens', element: page(<LensPage />) },
      { path: '/guides/woocommerce', element: page(<WooGuide />) },
      { path: '/place/:slug/:sku', element: page(<PlaceProductPage />) },
      { path: '/room', element: page(<RoomPlanner />) },
      { path: '/room/:shareId', element: page(<RoomPlanner />) },
      { path: '/brand', element: page(<RequireUser><BrandHub /></RequireUser>) },
      { path: '/brand/products/new', element: page(<RequireUser><ProductEditor /></RequireUser>) },
      { path: '/brand/products/:id', element: page(<RequireUser><ProductEditor /></RequireUser>) },
      { path: '/brand/tags', element: page(<RequireUser><TagSheet /></RequireUser>) },
      { path: '/brand/invoices/*', element: page(<RequireUser><InvoicePage /></RequireUser>) },
      { path: '/for-brands', element: page(<ForBrands />) },
      { path: '/admin', element: page(<RequireUser><Admin /></RequireUser>) },
      { path: '/dev/razorpay/:id', element: page(<RequireUser><DevRazorpay /></RequireUser>) },
      { path: '/dev/shopify/authorize', element: page(<RequireUser><DevShopify /></RequireUser>) },
      { path: '*', element: page(<NotFound />) },
    ],
  },
])

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } })

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  )
}
