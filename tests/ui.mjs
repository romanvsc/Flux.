import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync(".test", { recursive: true });
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-y",
  "-f",
  "lavfi",
  "-i",
  "testsrc2=s=720x1280:r=12",
  "-f",
  "lavfi",
  "-i",
  "sine",
  "-t",
  "1",
  "-c:v",
  "libx264",
  "-c:a",
  "aac",
  ".test/ui.mp4",
]);
const server = spawn(process.execPath, ["apps/server/main.ts"], {
  env: { ...process.env, FLUX_PORT: "48372" },
  stdio: ["ignore", "pipe", "inherit"],
});
const ready = Promise.race([
  once(server.stdout, "data"),
  once(server, "exit").then(() => {
    throw Error("Puerto de pruebas ocupado");
  }),
]);
let browser;
try {
  await ready;
  browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  p.on("requestfailed", (r) => {
    if (r.failure()?.errorText !== "net::ERR_ABORTED") errors.push(r.url());
  });
  await p.goto("http://127.0.0.1:48372/");
  await p.getByText("Seleccionar archivo").waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: ".test/light.png" });
  await p.getByTitle("Tema oscuro").click();
  await p.locator("input[type=file]").setInputFiles(".test/ui.mp4");
  await p.getByText("Guardar video").waitFor();
  await p.waitForFunction(
    () => document.querySelector("video")?.readyState >= 2,
  );
  await p.locator(".timeline img").first().waitFor();
  await p.getByLabel("Inicio (s)").fill("0.2");
  await p.getByLabel("Fin (s)").fill("0.8");
  await p.getByText("00:00.60", { exact: true }).waitFor();
  await p.getByRole("button", { name: "Probar" }).click();
  await p.waitForTimeout(950);
  await p.getByRole("button", { name: "GIF", exact: true }).click();
  await p.getByText("Guardar GIF").waitFor();
  await p.getByRole("button", { name: "Fotograma", exact: true }).click();
  await p.getByText("Guardar fotograma").waitFor();
  await p.getByRole("button", { name: "Video", exact: true }).click();
  await p.screenshot({ path: ".test/dark.png", fullPage: true });
  await p.getByText("Audio", { exact: true }).click();
  await p.getByRole("button", { name: "WAV" }).click();
  await p.setViewportSize({ width: 375, height: 750 });
  await p.screenshot({ path: ".test/mobile.png", fullPage: true });
  assert(await p.getByText("Guardar audio").isVisible());
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await p.getByTitle("Cambiar origen").click();
  await p.getByTitle("Ajustes").click();
  await p.getByLabel("Formato predeterminado").selectOption("mp3");
  await p.getByLabel("Calidad MP3").selectOption("192");
  await p.getByLabel("Resolución de video").selectOption("480");
  await p.getByRole("button", { name: "Actualizar" }).waitFor();
  await p.waitForFunction(
    () => !document.querySelector("dialog .prefs button")?.disabled,
  );
  await p.screenshot({ path: ".test/settings.png" });
  await p.getByTitle("Cerrar", { exact: true }).click();
  await p.reload();
  await p.getByTitle("Tema claro").waitFor();
  await p.locator("input[type=file]").setInputFiles(".test/ui.mp4");
  await p.getByText("Guardar audio").waitFor();
  assert.equal(await p.locator("fieldset select").inputValue(), "192");
  await p.getByTitle("Cambiar origen").click();
  await p.getByTitle("Ajustes").click();
  await p.getByRole("button", { name: "Salir de Flux" }).click();
  await p.getByText(/Flux se cerró/).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Chrome: temas, archivo, formatos, preferencias, ancho móvil y cierre OK",
  );
} finally {
  await browser?.close();
  if (server.exitCode === null) server.kill();
}
