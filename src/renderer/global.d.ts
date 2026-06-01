import type { AsideAPI } from "../shared/ipc";
declare global {
  interface Window { aside: AsideAPI; }
}
export {};
