import { run } from "./process.ts";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import type { Format } from "../contracts/index.ts";
import { mkdir, readFile, writeFile } from "node:fs/promises";
const settingsDir = path.resolve(import.meta.dirname, "../../.tools");
const preference = path.join(settingsDir, "folder.txt");
export async function folder() {
  const value = await readFile(preference, "utf8").catch(() => "");
  return value && path.isAbsolute(value) && existsSync(value) ? value : "";
}
async function native(script: string) {
  return run("powershell.exe", [
    "-NoProfile",
    "-Sta",
    "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64"),
  ]);
}
export async function chooseFolder(reset: boolean) {
  let value = "";
  if (!reset) {
    value = await native(`
 $ErrorActionPreference='Stop'
 Add-Type -AssemblyName System.Windows.Forms
 [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
 $owner=New-Object Windows.Forms.Form
 $owner.TopMost=$true
 $owner.ShowInTaskbar=$false
 $owner.Opacity=0
 $owner.Show()
 $dialog=New-Object Windows.Forms.FolderBrowserDialog
 $dialog.Description='Flux - Carpeta inicial para Guardar como'
 if($dialog.ShowDialog($owner) -eq 'OK'){[Console]::Write($dialog.SelectedPath)}
 $dialog.Dispose()
 $owner.Dispose()`);
    if (!value) return folder();
  }
  await mkdir(settingsDir, { recursive: true });
  await writeFile(preference, value);
  return value;
}
export async function saveAs(title: string, format: Format) {
  const name =
    title
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .slice(0, 115)
      .trim() || "Flux";
  const initial = Buffer.from(await folder()).toString("base64");
  const encoded = Buffer.from(name + "." + format).toString("base64");
  const script = `
 $ErrorActionPreference='Stop'
 Add-Type -AssemblyName System.Windows.Forms
 [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
 $owner=New-Object Windows.Forms.Form
 $owner.TopMost=$true
 $owner.ShowInTaskbar=$false
 $owner.Opacity=0
 $owner.Show()
 $dialog=New-Object Windows.Forms.SaveFileDialog
 if('${initial}'){ $dialog.InitialDirectory=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${initial}')) }
 $dialog.Filter='${format.toUpperCase()} (*.${format})|*.${format}'
 $dialog.FileName=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))
 $dialog.OverwritePrompt=$false
 while($dialog.ShowDialog($owner) -eq 'OK'){
 if([IO.File]::Exists($dialog.FileName)){
 [void][Windows.Forms.MessageBox]::Show($owner,'El archivo ya existe. Usa otro nombre.','Flux.')
 }else{[Console]::Write($dialog.FileName);break}
 }
 $dialog.Dispose()
 $owner.Dispose()`;
  const file = await native(script);
  if (
    file &&
    (!path.isAbsolute(file) ||
      path.extname(file).toLowerCase() !== "." + format)
  )
    throw Error("Usá la extensión ." + format);
  return file;
}
export function reveal(file: string) {
  if (!existsSync(file)) throw Error("El archivo ya no está en esa carpeta.");
  spawn("explorer.exe", ["/select,", file], {
    windowsHide: true,
    stdio: "ignore",
  }).unref();
}
