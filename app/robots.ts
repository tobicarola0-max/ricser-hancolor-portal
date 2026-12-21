import type { MetadataRoute } from 'next';
/* Es un portal privado: no tiene que aparecer en buscadores */
export default function robots(): MetadataRoute.Robots { return { rules: { userAgent: '*', disallow: '/' } }; }
