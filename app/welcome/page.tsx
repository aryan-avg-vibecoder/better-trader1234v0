"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeCheck, CheckCircle2, Clock3, IndianRupee, MessageSquareText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Logo } from "@/components/site/logo";
import { PhoneLive } from "@/components/site/phone-live";
import { Tilt } from "@/components/site/fx/tilt";

interface Me {
  name: string;
  phone: string;
  broker: string;
  plan: string;
  welcomeSent: boolean | null;
  botLinked: boolean;
  botNumber: string | null;
}

function prettyPhone(p: string): string {
  return p.length === 12 ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : `+${p}`;
}

export default function WelcomePage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/me");
      if (cancelled) return;
      if (!res.ok) {
        router.replace("/signup");
        return;
      }
      const data = await res.json();
      setMe(data.user);
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const first = me?.name?.split(/\s+/)[0] ?? "";

  return (
    <div className="min-h-dvh">
      <header className="border-b border-border/60">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-6">
          <Logo intro />
          <span className="text-sm text-muted-foreground">Step 3 of 3 · Go live</span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-6 py-12">
        {!me ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading your account">
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="flex flex-col gap-10">
            <div className="flex flex-col items-center gap-3 text-center">
              <span className="pulse-dot flex size-14 items-center justify-center rounded-full bg-primary/15">
                <BadgeCheck className="size-7 text-primary" aria-hidden />
              </span>
              <h1 className="font-display text-4xl sm:text-5xl">
                You&apos;re <em className="text-gold">in{first ? `, ${first}` : ""}.</em>
              </h1>
              <p className="max-w-xl text-lg text-muted-foreground">
                Your WhatsApp number is registered with the journal bot. Here&apos;s what happens next.
              </p>
            </div>

            <div className="grid items-start gap-6 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="flex flex-col gap-5">
                <Card>
                  <CardHeader>
                    <CardTitle>What happens now</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-5">
                    <div className="flex items-start gap-3.5">
                      <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                      <div>
                        <p className="font-medium">Number registered</p>
                        <p className="text-sm text-muted-foreground">
                          <span className="font-mono tabular-nums">{prettyPhone(me.phone)}</span>
                          {" is on the bot's list, linked to "}
                          {me.broker}.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3.5">
                      {me.botLinked || me.welcomeSent ? (
                        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                      ) : (
                        <Clock3 className="mt-0.5 size-5 shrink-0 text-chart-3" aria-hidden />
                      )}
                      <div>
                        <p className="font-medium">
                          {me.botLinked
                            ? "You're connected to the bot"
                            : me.welcomeSent
                              ? "The bot has texted you"
                              : "Say hi to the bot to start"}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {me.botLinked
                            ? "You've already chatted with the bot — text a trade any time and it lands in your journal."
                            : me.welcomeSent
                              ? "Open WhatsApp — your welcome message is waiting. Reply to start journaling."
                              : "WhatsApp only lets the bot message you after you text it first. Send a quick “hi” to the bot to open the chat."}
                        </p>
                        {!me.botLinked && !me.welcomeSent && me.botNumber && (
                          <Button asChild size="sm" className="mt-2.5">
                            <a
                              href={`https://wa.me/${me.botNumber}?text=hi`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Open WhatsApp & say hi →
                            </a>
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-start gap-3.5">
                      <IndianRupee className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                      <div>
                        <p className="font-medium">Free while in beta</p>
                        <p className="text-sm text-muted-foreground">
                          Everything is included at ₹0 today. Paid plans (Pro at ₹499/mo) come later — you&apos;ll
                          hear from us well before anything changes.
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2.5">
                      <MessageSquareText className="size-5 text-primary" aria-hidden />
                      Your first message
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <p className="text-sm text-muted-foreground">
                      Once you&apos;re chatting with the bot, send a real trade in plain language:
                    </p>
                    <p className="rounded-lg bg-muted/60 px-4 py-3 font-mono text-sm">
                      bought 2 lots nifty 24500 CE at 118, sold at 146. BO retest, followed plan
                    </p>
                    <p className="text-sm text-muted-foreground">
                      It parses the trade, checks the numbers against the live market, and logs it to the
                      journal you&apos;ll see on your dashboard.
                    </p>
                  </CardContent>
                </Card>

                <div className="flex flex-wrap gap-3">
                  <Button asChild size="lg">
                    <Link href="/dashboard">Go to my dashboard →</Link>
                  </Button>
                  <Button asChild size="lg" variant="outline">
                    <Link href="/">Back to home</Link>
                  </Button>
                </div>
              </div>

              <div className="hidden justify-center lg:flex">
                <Tilt>
                  <PhoneLive
                    items={[
                      {
                        from: "bot",
                        time: "now",
                        body: (
                          <span className="flex flex-col gap-1">
                            <span>
                              Hi {first || "trader"}! 👋 Welcome to <b>Better Trader</b> — your
                              trading journal, right here on WhatsApp.
                            </span>
                            <span className="text-muted-foreground">
                              ✅ Your number is registered ({me.broker}).
                            </span>
                            <span className="text-muted-foreground">🆓 Free while in beta.</span>
                          </span>
                        ),
                      },
                      {
                        from: "bot",
                        time: "now",
                        body: (
                          <span>
                            Text me your first trade in plain language and I&apos;ll log it. Type
                            /help anytime.
                          </span>
                        ),
                      },
                    ]}
                  />
                </Tilt>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
