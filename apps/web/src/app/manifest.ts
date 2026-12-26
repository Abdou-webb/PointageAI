import type { MetadataRoute } from "next";

// Installation sur l'écran d'accueil du téléphone (Android : « Installer l'application »,
// iPhone : Partager > « Sur l'écran d'accueil »)
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PointageAI",
    short_name: "PointageAI",
    description: "Fiches de pointage lues et contrôlées sans ressaisie.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#24456f",
    lang: "fr",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
