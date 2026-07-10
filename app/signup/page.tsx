"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { AuthShell } from "@/components/site/auth-shell";
import { ModeSwitch } from "@/components/site/mode-switch";
import { BROKERS } from "@/lib/brokers";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [broker, setBroker] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [optIn, setOptIn] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Two stages: fill the form → get a WhatsApp code → enter it. The account is
  // only created once the code checks out on the server.
  const [stage, setStage] = useState<"form" | "verify">("form");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  function payload() {
    return { name, email, phone, broker, password, whatsappOptIn: optIn };
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    if (!broker) {
      setError("Please pick your broker.");
      return;
    }
    if (!optIn) {
      setError("Please tick the WhatsApp box — the journal works entirely over WhatsApp, so we need your OK to message you there.");
      return;
    }
    setPending(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Something went wrong — try again.");
        setPending(false);
        return;
      }
      setNotice(`We sent a 6-digit code on WhatsApp to +91 ${phone}.`);
      setStage("verify");
      setPending(false);
    } catch {
      setError("Network error — check your connection and try again.");
      setPending(false);
    }
  }

  async function handleVerify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from WhatsApp.");
      return;
    }
    setPending(true);
    try {
      const res = await fetch("/api/auth/signup/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't verify that code — try again.");
        setPending(false);
        return;
      }
      router.push("/welcome");
    } catch {
      setError("Network error — check your connection and try again.");
      setPending(false);
    }
  }

  async function handleResend() {
    if (pending) return;
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't resend the code — try again.");
      } else {
        setNotice(`New code sent on WhatsApp to +91 ${phone}.`);
        setCode("");
      }
    } catch {
      setError("Network error — check your connection and try again.");
    }
    setPending(false);
  }

  function backToForm() {
    setStage("form");
    setCode("");
    setError(null);
    setNotice(null);
  }

  return (
    <AuthShell>
      <div className="flex w-full max-w-md flex-col gap-5">
        <ModeSwitch active="signup" />
        <Card className="border-border/70 bg-card/60 shadow-2xl shadow-black/30 backdrop-blur-md">
          <CardHeader>
            <CardTitle className="font-display text-3xl font-normal">
              {stage === "form" ? (
                <>
                  Start your <em className="text-gold">journal.</em>
                </>
              ) : (
                <>
                  Verify your <em className="text-gold">WhatsApp.</em>
                </>
              )}
            </CardTitle>
            <CardDescription className="text-[15px]">
              {stage === "form"
                ? "Two minutes to connect. Free while in beta."
                : "Enter the code we just sent you on WhatsApp."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {stage === "form" ? (
              <form onSubmit={handleSubmit} noValidate>
                <FieldGroup>
                  {error && (
                    <Alert variant="destructive" role="alert">
                      <AlertTitle>{error}</AlertTitle>
                    </Alert>
                  )}
                  <Field>
                    <FieldLabel htmlFor="name">Full name</FieldLabel>
                    <Input
                      id="name"
                      autoComplete="name"
                      placeholder="Aryan Jain"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="email">Email</FieldLabel>
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      placeholder="name@email.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="phone">WhatsApp number</FieldLabel>
                    <InputGroup>
                      <InputGroupAddon>
                        <InputGroupText>+91</InputGroupText>
                      </InputGroupAddon>
                      <InputGroupInput
                        id="phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        placeholder="98765 43210"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        required
                      />
                    </InputGroup>
                    <FieldDescription>
                      We&apos;ll send a one-time code here to confirm it&apos;s yours.
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="broker">Your broker</FieldLabel>
                    <Select value={broker} onValueChange={setBroker}>
                      <SelectTrigger id="broker" className="w-full">
                        <SelectValue placeholder="Where do you trade?" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {BROKERS.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="password">Password</FieldLabel>
                    <InputGroup>
                      <InputGroupInput
                        id="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="At least 8 characters"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={8}
                      />
                      <InputGroupAddon align="inline-end">
                        <InputGroupButton
                          type="button"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowPassword((s) => !s)}
                        >
                          {showPassword ? <EyeOff /> : <Eye />}
                        </InputGroupButton>
                      </InputGroupAddon>
                    </InputGroup>
                  </Field>
                  <Field>
                    <label htmlFor="whatsapp-opt-in" className="flex items-start gap-3 text-sm leading-relaxed text-muted-foreground">
                      <input
                        id="whatsapp-opt-in"
                        type="checkbox"
                        checked={optIn}
                        onChange={(e) => setOptIn(e.target.checked)}
                        required
                        className="mt-0.5 size-4 shrink-0 accent-primary"
                      />
                      <span>
                        I agree to receive messages from Better Trader on WhatsApp at this number —
                        verification codes, replies to my trades, daily journal check-ins, and my weekly
                        scorecard. I can text <span className="font-medium text-foreground">STOP</span> anytime to
                        pause them.
                      </span>
                    </label>
                  </Field>
                  <Button type="submit" size="lg" disabled={pending} className="w-full">
                    {pending && <Spinner data-icon="inline-start" />}
                    {pending ? "Sending code…" : "Send WhatsApp code →"}
                  </Button>
                  <p className="text-center text-xs leading-relaxed text-muted-foreground">
                    By creating an account you agree to our{" "}
                    <Link href="/terms" className="underline underline-offset-2 hover:text-foreground">
                      Terms of Service
                    </Link>{" "}
                    and{" "}
                    <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
                      Privacy Policy
                    </Link>
                    .
                  </p>
                </FieldGroup>
              </form>
            ) : (
              <form onSubmit={handleVerify} noValidate>
                <FieldGroup>
                  {error && (
                    <Alert variant="destructive" role="alert">
                      <AlertTitle>{error}</AlertTitle>
                    </Alert>
                  )}
                  {notice && !error && (
                    <Alert role="status">
                      <AlertTitle>{notice}</AlertTitle>
                    </Alert>
                  )}
                  <Field>
                    <FieldLabel htmlFor="code">6-digit code</FieldLabel>
                    <Input
                      id="code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="123456"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      autoFocus
                      required
                    />
                    <FieldDescription>Sent on WhatsApp to +91 {phone}. Expires in 10 minutes.</FieldDescription>
                  </Field>
                  <Button type="submit" size="lg" disabled={pending} className="w-full">
                    {pending && <Spinner data-icon="inline-start" />}
                    {pending ? "Verifying…" : "Verify & create account →"}
                  </Button>
                  <div className="flex items-center justify-between text-sm">
                    <button
                      type="button"
                      onClick={handleResend}
                      disabled={pending}
                      className="font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      Resend code
                    </button>
                    <button
                      type="button"
                      onClick={backToForm}
                      disabled={pending}
                      className="text-muted-foreground hover:underline disabled:opacity-50"
                    >
                      Change number
                    </button>
                  </div>
                </FieldGroup>
              </form>
            )}
          </CardContent>
        </Card>
        <p className="text-center text-sm text-muted-foreground">
          Already journaling with us?{" "}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
