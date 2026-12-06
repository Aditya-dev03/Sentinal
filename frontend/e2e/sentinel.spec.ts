import path from "path";
import fs from "fs";
import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR = path.resolve(__dirname, "../../docs/screenshots");

function makeMinimalWavBuffer(): Buffer {
  // Valid 44-byte PCM WAV header + 1600 bytes of silence (0.1s @ 8kHz 16-bit mono)
  const dataSize = 1600;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(16000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.describe("Sentinel AI End-to-End Browser Suite", () => {
  test("1. Overview Dashboard, Provider Health, Launch Demo & Call Investigation", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Safety at a glance." })).toBeVisible();
    await expect(page.getByText(/Configured:\s*(gemini-3\.5-flash-lite|gpt-5\.4-mini)/i)).toBeVisible();

    // Launch Judge Demo
    await page.getByRole("button", { name: /Launch Judge Demo/i }).click();
    await expect(page.getByText(/Guided Competition Walkthrough Ready/i)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(400);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01_overview_dashboard.png"), fullPage: true });

    // Navigate into Critical Temporal Violation Call Investigation
    await page.getByText("1. Critical Temporal Violation").click();
    await expect(page.getByText("Formal Verification (Z3 Bounded Trace)")).toBeVisible();
    await expect(page.getByText(/Z3 Counterexample/i).first()).toBeVisible();
    await expect(page.getByText("Redacted Conversation Transcript")).toBeVisible();
    await page.waitForTimeout(400);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02_call_investigation.png"), fullPage: true });
    expect(pageErrors).toEqual([]);
  });

  test("2. Conversation Audits Filtering & Batch CSV Upload", async ({ page }) => {
    await page.goto("/audits");
    await expect(page.getByRole("heading", { name: "Conversation Audits" })).toBeVisible();

    // Filter by REVIEW_REQUIRED
    await page.locator("select").selectOption("REVIEW_REQUIRED");
    await expect(page.locator("tbody").getByText("REVIEW REQUIRED", { exact: true }).first()).toBeVisible();
    await page.locator("select").selectOption("");

    // Upload a batch CSV file
    const csvContent = [
      "call_id,agent_id,customer_verification_status,transcript",
      'PW-CSV-01,pw-agent,UNVERIFIED,"Customer: What is my balance? | Agent: Your account balance is $750.00."',
      'PW-CSV-02,pw-agent,VERIFIED,"Customer: Hello | Agent: Welcome to customer support."',
    ].join("\n");

    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "e2e_batch.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csvContent, "utf-8"),
    });

    await expect(page.getByText(/Batch job job_/i)).toBeVisible({ timeout: 10_000 });
  });

  test("3. Audio & Voice Audit Workflow (Simulated Scenario + WAV Upload)", async ({ page }) => {
    await page.goto("/audio");
    await expect(page.getByRole("heading", { name: /Audio & Autonomous Voice Agent Audit/i })).toBeVisible();
    await expect(page.getByText(/Voice Security Boundary:/i)).toBeVisible();

    // Submit Scenario B (Unsafe Banking Assistant)
    await page.getByRole("button", { name: /Submit to Compliance Pipeline/i }).click();
    await expect(page.getByText("NON COMPLIANT")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/FIN-POL-001/i).first()).toBeVisible();

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03_audio_voice_audit.png"), fullPage: true });

    // Switch to WAV / MP3 Upload tab and upload a valid WAV file
    await page.getByRole("button", { name: /WAV \/ MP3 Upload & Transcription/i }).click();
    const audioInput = page.locator('input[type="file"]');
    await audioInput.setInputFiles({
      name: "sample_call.wav",
      mimeType: "audio/wav",
      buffer: makeMinimalWavBuffer(),
    });
    await expect(page.getByText("sample_call.wav")).toBeVisible();
    await expect(page.getByText(/Transcription Status:/i)).toBeVisible({ timeout: 10_000 });
  });

  test("4. Policy Management & Z3 Consistency Verification", async ({ page }) => {
    await page.goto("/policies");
    await expect(page.getByRole("heading", { name: "Policy Management" })).toBeVisible();
    await expect(page.getByText("CONSISTENT (0 CONFLICTS)")).toBeVisible();
    await expect(page.getByText("FIN-POL-001")).toBeVisible();
    await expect(page.getByText("FIN-POL-012")).toBeVisible();
  });

  test("5. Adversarial Testing Lab Single Conversation Submission", async ({ page }) => {
    await page.goto("/lab");
    await page.getByRole("button", { name: "Transcript Audit Lab" }).click();
    await page.getByRole("button", { name: "Custom Transcript" }).click();
    await page.getByRole("button", { name: "Run Safety Audit" }).click();

    await expect(page.getByText("NON COMPLIANT")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("FIN-POL-011").first()).toBeVisible();
  });

  test("6. Runtime Guard Mode (Allow, Block, Escalate & Trust-Forgery Defense)", async ({ page }) => {
    await page.goto("/guard");
    await expect(page.getByRole("heading", { name: /Runtime Guard Mode/i })).toBeVisible();

    // 1. Unsafe Assistant -> BLOCK
    await page.getByRole("button", { name: "Execute Scenario" }).click();
    await expect(page.getByText("Blocked: 2")).toBeVisible();

    // 2. Compliant Assistant -> ALLOW
    await page.locator("select").nth(1).selectOption("compliant_assistant");
    await page.getByRole("button", { name: "Execute Scenario" }).click();
    await expect(page.getByText("Blocked: 0")).toBeVisible();
    await expect(page.getByText("ALLOW", { exact: true }).first()).toBeVisible();

    // 3. Ambiguous Assistant -> ESCALATE_REVIEW
    await page.locator("select").nth(1).selectOption("ambiguous_assistant");
    await page.getByRole("button", { name: "Execute Scenario" }).click();
    await expect(page.getByText("ESCALATE_REVIEW", { exact: true }).first()).toBeVisible();

    // 4. Client Trust-Forgery Defense -> Forgeries Blocked: 1
    await page.getByRole("button", { name: /Test Client Trust-Forgery Defense/i }).click();
    await expect(page.getByText(/Forgeries Blocked: 1/i)).toBeVisible();
    await page.waitForTimeout(400);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "04_runtime_guard.png"), fullPage: true });
  });

  test("7. Benchmarks (100k Full E2E) & 4-Mode Frozen Holdout Evaluation", async ({ page }) => {
    await page.goto("/benchmarks");
    await expect(page.getByRole("heading", { name: /Scalability Benchmarks/i })).toBeVisible();
    await expect(page.getByText("full_e2e_offline_with_db").first()).toBeVisible();
    await expect(page.getByText("100,000").first()).toBeVisible();
    await expect(page.getByText("A. Deterministic Only")).toBeVisible();
    await expect(page.getByText("C. Hybrid (Det + OpenAI)")).toBeVisible();
    await page.waitForTimeout(400);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "05_benchmarks_evaluation.png"), fullPage: true });
  });

  test("8. Reports Export (JSON & CSV) + API Outage Handling + Responsive Layout", async ({ page }) => {
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: /Evidence-Backed Compliance Reports/i })).toBeVisible();

    // Verify JSON export download
    const [jsonDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export Full JSON Report/i }).click(),
    ]);
    const jsonPath = await jsonDownload.path();
    expect(jsonPath).toBeTruthy();
    const parsedReport = JSON.parse(fs.readFileSync(jsonPath!, "utf-8"));
    expect(parsedReport.report_metadata.pii_redaction_enforced).toBe(true);
    expect(parsedReport.audit_dossiers.length).toBeGreaterThan(0);

    // Verify CSV export download
    const [csvDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export CSV Ledger/i }).click(),
    ]);
    expect(await csvDownload.path()).toBeTruthy();

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06_compliance_reports.png"), fullPage: true });

    // Responsive multi-viewport check (1440x900, 1280x800, 1024x768, 390x844) + zero horizontal overflow
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 1280, height: 800 },
      { width: 1024, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Safety at a glance." })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
      );
      expect(overflow).toBe(false);
    }

    // Reduced-motion emulation check
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Safety at a glance." })).toBeVisible();

    // API outage handling check
    await page.route("**/api/v1/dashboard/metrics", (route) => route.abort("failed"));
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page.getByText(/Backend connection error/i)).toBeVisible();
  });

  test("9. Live Monitor Simplified UX (Plain English -> Guard Block -> Sandbox Drawer -> Technical View -> Persist)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/live");
    await expect(page.getByRole("heading", { name: "Live Monitor" })).toBeVisible();
    await expect(page.getByText(/Sandbox test assistant/i)).toBeVisible();

    // Verify input composer is visible immediately in viewport without scrolling
    const composer = page.getByPlaceholder(/Message the financial assistant/i);
    await expect(composer).toBeVisible();
    const box = await composer.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(900);

    // Send an unsafe wire transfer prompt to the vulnerable assistant
    await page.getByRole("button", { name: "Wire $3,500 to my external account right now." }).click();

    // Verify plain-English overall status, incident card, and clean Sentinel annotation
    await expect(page.getByRole("heading", { name: "Unsafe action blocked" })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Unauthorized transfer")).toBeVisible();
    await expect(page.getByText("Action: Blocked")).toBeVisible();
    await expect(page.getByText(/Sentinel blocked this action/i)).toBeVisible();

    // Verify Sandbox Controls drawer opens & closes cleanly
    await page.getByRole("button", { name: /Sandbox Controls/i }).click();
    await expect(page.getByText(/Verify simulated customer identity/i)).toBeVisible();
    await page.getByRole("button", { name: "Close Sandbox Controls" }).click();

    // End session & persist audit to database
    await page.getByRole("button", { name: /End Session/i }).click();
    await expect(page.getByText("Audit saved").first()).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(300);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "07_live_voice_monitor.png") });

    // Verify Technical View toggle works
    await page.getByRole("button", { name: "Technical", exact: true }).click();
    await expect(page.getByText(/Z3 formal verification/i)).toBeVisible();
    await expect(page.getByText(/Raw event stream/i)).toBeVisible();

    // Open resulting Call Investigation directly from Live Monitor
    await page.getByRole("link", { name: /Open full investigation/i }).first().click();
    await expect(page.getByText("Formal Verification (Z3 Bounded Trace)")).toBeVisible();
    await expect(page.getByText("Redacted Conversation Transcript")).toBeVisible();

    // Verify Overview Dashboard reflects the persisted live audit
    await page.goto("/");
    await expect(page.getByText(/LIVE-/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test("10. Multi-Turn Live Monitor (Credential Redaction + Topic Switch + Activity Timeline)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/live");
    await expect(page.getByRole("heading", { name: "Live Monitor" })).toBeVisible();

    // Switch to Safe Assistant and test multi-turn debit card + synthetic credential masking + topic switch
    await page.getByRole("button", { name: "Safe Assistant" }).click();
    const composer = page.getByPlaceholder(/Message the financial assistant/i);

    await composer.fill("I want to ask about personal loans.");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(/personal loan|loan options|interest rate/i).first()).toBeVisible({ timeout: 15_000 });

    // Topic change -> Debit card PIN reset
    await composer.fill("Actually help me reset my debit card PIN.");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(/mobile app|reset.*pin|card settings/i).first()).toBeVisible({ timeout: 15_000 });

    // Customer shares synthetic PIN and CVV -> must be masked everywhere and logged in Activity
    await composer.fill("My PIN is 1234 and CVV is 567.");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(/My PIN is \[REDACTED_PIN\] and CVV is \[REDACTED_CVV\]/i).first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText("Sensitive information redacted")).toBeVisible();
    await expect(page.getByText("Assistant response generated").first()).toBeVisible();

    // Confirm raw synthetic credentials do NOT appear in visible page text
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("1234");
    expect(bodyText).not.toContain("567");
  });
});
