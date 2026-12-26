import { Suspense, type ReactNode } from "react";
import { SessionGuardMount } from "@/features/auth/components/session-guard-mount";
import { Footer } from "@/components/layout/footer";
import { Header } from "@/components/layout/header";
import { ToTop } from "@/components/layout/to-top";
import { ScrollToTopOnNavigate } from "@/components/layout/scroll-to-top-on-navigate";
import { WhatsappFab } from "@/components/layout/whatsapp-fab";
import { TopBanner } from "@/components/layout/top-banner";
import { CartDrawer } from "@/features/cart/components/cart-drawer";
import { AuthModal } from "@/features/auth/components/auth-modal";
import { FavDrawer } from "@/features/wishlist/components/fav-drawer";
import { StoreSeasonDecoration } from "@/features/settings/components/store-season-decoration";

export default function StorefrontLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* Carrito y favoritos son de QUIEN inició sesión: si cambia el usuario o
          se cierra sesión, se limpia todo lo guardado en el navegador.
          OJO: este layout no puede leer cookies ni headers (ni acá ni en lo que
          monta): con eso alcanza para que ninguna página salga de la CDN. */}
      <SessionGuardMount />
      {/* useSearchParams necesita Suspense en el layout (Next 15+). */}
      <Suspense fallback={null}>
        <ScrollToTopOnNavigate />
      </Suspense>
      <Header />
      <TopBanner />
      <main className="flex-1">{children}</main>
      <Footer />
      <CartDrawer />
      <AuthModal />
      <FavDrawer />
      <ToTop />
      <WhatsappFab />
      <StoreSeasonDecoration />
    </div>
  );
}
