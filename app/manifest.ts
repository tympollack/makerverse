import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "makerverse-pos",
    name: "Makerverse Booth POS",
    short_name: "Makerverse",
    description: "Offline-capable booth point of sale and NFC provenance terminal for Makerverse vendors.",
    start_url: "/vendor/pos",
    scope: "/",
    display: "standalone",
    background_color: "#1A1A1A",
    theme_color: "#CC5500",
    icons: [
      {
        src: "/icons/makerverse-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/makerverse-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/makerverse-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
