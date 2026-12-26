import Image from "next/image";
import Link from "next/link";
import { getBrandSettings } from "@/features/settings/service";
import { CartButton } from "@/features/cart/components/cart-button";
import { SearchBox } from "@/features/products/components/search-box";
import {
  HeaderAccount,
  HeaderBell,
} from "@/features/auth/components/header-session";
import { FavButton } from "@/features/wishlist/components/fav-button";
import { BrandMark } from "./brand-mark";
import { StoreNav } from "./store-nav";
import { ThemeSwitcher } from "./theme-switcher";

export async function Header() {
  // Nada de sesión acá: leer la cookie obligaría a rearmar cada página en cada
  // visita. Quién entró lo resuelve el navegador (HeaderAccount / HeaderBell).
  const brand = await getBrandSettings();
  // Vidriera digital: catálogo puro, sin nada que dependa de comprar online
  // (carrito, favoritos, login, notificaciones). El logo, el buscador y el
  // nav siguen igual (Ale, 2026-08-09).
  const isVidriera = brand.businessMode === "vidriera";

  return (
    <>
      <header className="topbar store-topbar">
        <Link href="/" className="brand">
          {brand.logoUrl ? (
            <Image
              src={brand.logoUrl}
              alt="Hefesto 3D"
              width={40}
              height={40}
              // Redondeado (2026-07-24): el logo es cuadrado y con las puntas
              // vivas quedaba feo. Mismo tratamiento en el panel admin.
              className="h-9 w-9 rounded-lg object-cover"
              priority
            />
          ) : (
            <BrandMark size={38} />
          )}
          <span className="brand-col">
            <span className="brand-name" data-preview-name>
              HEFESTO<b> 3D</b>
            </span>
            <span className="brand-sub" data-preview-slogan>
              {brand.slogan || "Forjado en capas"}
            </span>
          </span>
        </Link>

        <div className="store-search-wrap">
          <SearchBox />
        </div>

        <div className="store-actions">
          <span className="store-theme">
            <ThemeSwitcher compact />
          </span>
          {!isVidriera ? (
            <>
              {/* Secundarias: en mobile viven dentro de Mi cuenta (CSS las oculta) */}
              <span className="store-extra-actions">
                <FavButton />
                <HeaderBell />
              </span>
              <CartButton />

              <HeaderAccount />
            </>
          ) : null}
        </div>
      </header>

      <div className="store-subnav">
        <div className="store-wrap">
          <StoreNav />
        </div>
      </div>
    </>
  );
}
