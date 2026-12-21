import "@mantine/core/styles.css";
import "./wall.css";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SettingsPage } from "./SettingsPage";
import { Wall } from "./Wall";

const queryClient = new QueryClient();
const onWall = window.location.pathname.replace(/\/+$/, "") === "/wall";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

createRoot(root).render(
  <StrictMode>
    <MantineProvider defaultColorScheme={onWall ? "dark" : "auto"} forceColorScheme={onWall ? "dark" : undefined} theme={{ cursorType: "pointer" }}>
      <QueryClientProvider client={queryClient}>{onWall ? <Wall /> : <SettingsPage />}</QueryClientProvider>
    </MantineProvider>
  </StrictMode>,
);
