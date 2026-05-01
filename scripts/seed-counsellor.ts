// =============================================================================
// scripts/seed-counsellor.ts
// =============================================================================
// One-time setup: create the counsellor's auth user + profile row.
//
// Run with:
//   npm run seed:counsellor
//
// You'll be prompted for full name, email, and password. The password is
// hidden as you type. The user is created with email_confirm=true (no
// confirmation email needed) and role=counsellor in user metadata, which the
// `on_auth_user_created` trigger uses to set profiles.role correctly.
//
// Required env (in .env.local):
//   NEXT_PUBLIC_SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
// =============================================================================

import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { config as loadEnv } from "dotenv";
import { createClient } from "@supabase/supabase-js";

loadEnv({ path: resolve(process.cwd(), ".env.local") });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error(
    "Missing env vars. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.",
  );
  process.exit(1);
}

try {
  const payload = JSON.parse(
    Buffer.from(SERVICE_KEY.split(".")[1], "base64").toString("utf8"),
  );
  if (payload.role !== "service_role") {
    console.error(
      `\nERROR: SUPABASE_SERVICE_ROLE_KEY has role="${payload.role}", expected "service_role".`,
    );
    console.error(
      "Open Supabase Dashboard → Project Settings → API and copy the secret service_role key into .env.local.\n",
    );
    process.exit(1);
  }
} catch {
  // fall through; createClient will surface a clearer error
}

const sb = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => {
    rl.question(question, (ans) => {
      rl.close();
      res(ans.trim());
    });
  });
}

function promptPassword(question: string): Promise<string> {
  return new Promise((res) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.resume();
    stdin.setRawMode?.(true);
    stdin.setEncoding("utf8");
    let pw = "";
    const onData = (ch: string) => {
      const c = ch.toString();
      if (c === "\n" || c === "\r" || c === "") {
        stdin.setRawMode?.(false);
        stdin.pause();
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        res(pw);
      } else if (c === "") {
        // ctrl-c
        process.exit(1);
      } else if (c === "" || c === "\b") {
        if (pw.length > 0) {
          pw = pw.slice(0, -1);
          process.stdout.write("\b \b");
        }
      } else {
        pw += c;
        process.stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  // Refuse if a counsellor already exists.
  const { data: existing, error: existingErr } = await sb
    .from("profiles")
    .select("id, email")
    .eq("role", "counsellor")
    .limit(1);
  if (existingErr) throw new Error(`profiles read failed: ${existingErr.message}`);
  if (existing && existing.length > 0) {
    console.error(
      `\nA counsellor already exists: ${existing[0].email}\n` +
        "If you want to add another, do it manually in Supabase Dashboard → Authentication → Users.\n",
    );
    process.exit(1);
  }

  console.log("\nSeeding counsellor account.\n");
  const fullName = await prompt("Full name: ");
  const email = await prompt("Email:     ");
  const password = await promptPassword("Password (hidden): ");

  if (!fullName || !email || !password) {
    console.error("\nAll three fields are required.");
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("\nPassword must be at least 8 characters.");
    process.exit(1);
  }

  console.log("\nCreating user ...");
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role: "counsellor", full_name: fullName },
  });
  if (createErr) {
    console.error(`createUser failed: ${createErr.message}`);
    process.exit(1);
  }
  const userId = created.user?.id;
  if (!userId) {
    console.error("createUser returned no user id.");
    process.exit(1);
  }

  // Defensive: ensure the profiles row exists with role=counsellor.
  // (The trigger should have inserted it; this is a belt-and-braces upsert.)
  const { error: upsertErr } = await sb.from("profiles").upsert(
    {
      id: userId,
      email,
      full_name: fullName,
      role: "counsellor",
    },
    { onConflict: "id" },
  );
  if (upsertErr) {
    console.error(`profile upsert failed: ${upsertErr.message}`);
    process.exit(1);
  }

  console.log(`\nDone. Counsellor created: ${email}`);
  console.log("You can now sign in at /login with this email + password.\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
