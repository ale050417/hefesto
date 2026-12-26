import type { MetadataRoute } from "next";
import { listPublishedSlugs } from "@/features/products/services/catalogService";
import { siteUrl } from "@/lib/site";

// Se rehace como mucho una vez por hora: los buscadores lo piden seguido.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await listPublishedSlugs();

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: siteUrl,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${siteUrl}/catalogo`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/privacidad`,
      lastModified: new Date("2026-11-14"),
      changeFrequency: "yearly",
      priority: 0.2,
    },
    {
      url: `${siteUrl}/eliminar-cuenta`,
      lastModified: new Date("2026-11-14"),
      changeFrequency: "yearly",
      priority: 0.1,
    },
  ];

  const productRoutes: MetadataRoute.Sitemap = products.map((p) => ({
    url: `${siteUrl}/producto/${p.slug}`,
    lastModified: p.updatedAt,
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  return [...staticRoutes, ...productRoutes];
}
