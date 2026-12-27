// "Report a Bug" (publik-report.js draws the button and the page; src-tauri/src/publik_report.rs sends it and adds
// the menu entries). Before the sign-in the same page is in a window of its own, with no app around it.
import "./publik-report.js";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const seen: string[] = [];
/** Fixed names of pages for the report, never titles or prompts. */
export function visit(page: string): void {
  if (seen[seen.length - 1] !== page) seen.push(page);
}

const COLORS = {
  bg: "var(--bg-primary)",
  surface: "var(--bg-secondary-strong)",
  text: "var(--text-primary)",
  muted: "var(--text-secondary)",
  line: "var(--light-15)",
  font: "var(--font-ui)",
};

/** True: this window holds only the report page, so the app must not start in it. */
export function startReport(): boolean {
  const desktop = isTauri();
  PublikReport.mount({
    target: null,
    app: "Hickeyfield",
    colors: COLORS,
    pages: () => seen,
    ...(desktop && { signedIn: true, send: (report: PublikReportData) => invoke<PublikReportAnswer>("publik_report", { report }) }),
  });
  if (!desktop) return false;
  const info = invoke<{ version: string; os: string | null }>("publik_report_info").then(({ version, os }) => {
    PublikReport.mount({ target: null, version, os: os ?? undefined });
  });
  if ((window as { __publikReportOnly?: boolean }).__publikReportOnly) {
    visit("sign-in");
    void info.finally(() => {
      PublikReport.openReport();
      new MutationObserver(() => {
        if (!document.querySelector("publik-report[page]")) void invoke("publik_report_done");
      }).observe(document.body, { childList: true });
    });
    return true;
  }
  const openIfAsked = () =>
    void invoke<boolean>("publik_report_asked").then((asked) => asked && PublikReport.openReport());
  void listen("publik-report-open", openIfAsked).then(openIfAsked);
  return false;
}
