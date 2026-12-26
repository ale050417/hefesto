import Link from "next/link";
import { Pagination } from "@/components/shared/pagination";
import { FilterPanel } from "@/features/products/components/filter-panel";
import { SortSelect } from "@/features/products/components/sort-select";
import { ProductGrid } from "@/features/products/components/product-grid";
import { productFilterSchema } from "@/features/products/schemas";
import {
  listCategories,
  listProducts,
} from "@/features/products/services/catalogService";

/** Los filtros tal como vienen en la dirección (`{}` = catálogo completo). */
export async function CatalogoVista({ raw }: { raw: Record<string, string> }) {
  const parsed = productFilterSchema.safeParse(raw);
  const filter = parsed.success ? parsed.data : productFilterSchema.parse({});

  // El filtro de Material se sacó del panel (2026-07-24): una query menos.
  const [page, categories] = await Promise.all([
    listProducts(filter),
    listCategories(),
  ]);

  const baseParams = { ...raw };
  delete baseParams.page;

  return (
    <div className="store-wrap py-10">
      <nav className="text-dim text-sm">
        <Link href="/" className="hover:text-fg">
          Inicio
        </Link>{" "}
        / <span className="text-fg">Catálogo</span>
      </nav>
      <div className="sec-head mt-2">
        <div>
          <div className="eyebrow">Tienda</div>
          <h1 className="sec-title">
            {filter.q ? `Resultados para "${filter.q}"` : "Catálogo"}
          </h1>
          <div className="sec-sub">
            {page.total} {page.total === 1 ? "producto" : "productos"}
          </div>
        </div>
        <SortSelect sort={filter.sort} params={raw} />
      </div>

      <div className="catalog-grid mt-2">
        <FilterPanel categories={categories} params={raw} />
        <div>
          <ProductGrid products={page.items} />
          <Pagination
            page={page.page}
            totalPages={page.totalPages}
            params={baseParams}
          />
        </div>
      </div>
    </div>
  );
}
