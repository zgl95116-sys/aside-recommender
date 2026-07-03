import fs from "node:fs";
import { atomicWriteFileSync } from "./atomicWrite";
import path from "node:path";

export class GoalsStore {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  read(): string {
    if (!fs.existsSync(this.file)) return "";
    return fs.readFileSync(this.file, "utf8");
  }
  write(content: string) {
    atomicWriteFileSync(this.file, content);
  }
}
