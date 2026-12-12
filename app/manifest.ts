import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "香港現在適合出門嗎？",
    short_name: "香港出門",
    description: "以街燈看香港天氣、空氣和外出準備。",
    lang: "zh-Hant-HK",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#061827",
    theme_color: "#061827",
    icons: [
      {
        src: "/icons/crossing-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/crossing-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/crossing-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/crossing-180.png",
        sizes: "180x180",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
