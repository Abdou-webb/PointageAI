import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { cookies, headers } from "next/headers";
import { prisma } from "@pointage/db";

// Clés d'accès WebAuthn : Face ID, empreinte ou code du téléphone. La biométrie reste
// sur l'appareil ; le serveur vérifie une signature avec la clé publique enregistrée.

const RP_NAME = "PointageAI";
const COOKIE = "pa_webauthn";
const TTL_S = 300;
export const MAX_PASSKEYS = 5;

/** Origine attendue : WEBAUTHN_ORIGIN si défini (production), sinon l'hôte de la requête. */
async function relyingParty() {
  const fixed = process.env.WEBAUTHN_ORIGIN;
  if (fixed) return { origin: fixed, rpID: new URL(fixed).hostname };
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto =
    h.get("x-forwarded-proto") ?? (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https");
  return { origin: `${proto}://${host}`, rpID: host.replace(/:\d+$/, "") };
}

// ---------------------------------------------------------------------------
// Défi à usage unique, dans un cookie signé : pas de table, et il expire seul.
// ---------------------------------------------------------------------------

interface Challenge {
  c: string;
  p: "reg" | "auth";
  uid?: string;
  exp: number;
}

const sign = (data: string) =>
  createHmac("sha256", process.env.AUTH_SECRET ?? "")
    .update(data)
    .digest("base64url");

async function putChallenge(ch: Omit<Challenge, "exp">) {
  const data = Buffer.from(JSON.stringify({ ...ch, exp: Date.now() + TTL_S * 1000 })).toString("base64url");
  (await cookies()).set(COOKIE, `${data}.${sign(data)}`, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: TTL_S,
    path: "/",
  });
}

async function takeChallenge(purpose: Challenge["p"]): Promise<Challenge | null> {
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  jar.delete(COOKIE);
  if (!raw) return null;
  const [data, mac] = raw.split(".");
  if (!data || !mac) return null;
  const expected = Buffer.from(sign(data));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const ch = JSON.parse(Buffer.from(data, "base64url").toString()) as Challenge;
  return ch.p === purpose && ch.exp > Date.now() ? ch : null;
}

// ---------------------------------------------------------------------------
// Enregistrement d'un appareil (depuis « Mon compte »)
// ---------------------------------------------------------------------------

export async function registrationOptions(user: { id: string; email?: string | null; name?: string | null }) {
  const existing = await prisma.passkey.findMany({ where: { userId: user.id } });
  const { rpID } = await relyingParty();
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userName: user.email ?? user.id,
    userDisplayName: user.name ?? user.email ?? "",
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({
      id: p.id,
      transports: p.transports as AuthenticatorTransportFuture[],
    })),
    // clé « découvrable » : le pointeur se connecte sans saisir d'e-mail ;
    // vérification obligatoire : Face ID, empreinte ou code, pas un simple toucher
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await putChallenge({ c: options.challenge, p: "reg", uid: user.id });
  return options;
}

export async function saveRegistration(userId: string, response: RegistrationResponseJSON, name: string) {
  const ch = await takeChallenge("reg");
  if (!ch || ch.uid !== userId) return null;
  const { origin, rpID } = await relyingParty();
  const v = await verifyRegistrationResponse({
    response,
    expectedChallenge: ch.c,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  }).catch(() => null);
  if (!v?.verified) return null;

  const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
  return prisma.passkey.create({
    data: {
      id: credential.id,
      userId,
      publicKey: Buffer.from(credential.publicKey),
      counter: BigInt(credential.counter),
      transports: credential.transports ?? response.response.transports ?? [],
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      name,
    },
  });
}

// ---------------------------------------------------------------------------
// Connexion : sans e-mail (pointeur) ou en second facteur après le mot de passe
// ---------------------------------------------------------------------------

/** userId absent : le téléphone propose les comptes qu'il connaît. */
export async function authenticationOptions(userId?: string) {
  const { rpID } = await relyingParty();
  const allow = userId ? await prisma.passkey.findMany({ where: { userId } }) : [];
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: allow.map((p) => ({
      id: p.id,
      transports: p.transports as AuthenticatorTransportFuture[],
    })),
  });
  await putChallenge({ c: options.challenge, p: "auth", uid: userId });
  return options;
}

/** Renvoie l'utilisateur dont l'appareil a signé le défi, ou null. */
export async function verifyAssertion(raw: string, expectUserId?: string) {
  let response: AuthenticationResponseJSON;
  try {
    response = JSON.parse(raw) as AuthenticationResponseJSON;
  } catch {
    return null;
  }
  const ch = await takeChallenge("auth");
  if (!ch || (expectUserId && ch.uid !== expectUserId)) return null;
  const pk = await prisma.passkey.findUnique({ where: { id: response.id }, include: { user: true } });
  if (!pk || (expectUserId && pk.userId !== expectUserId)) return null;

  const { origin, rpID } = await relyingParty();
  const v = await verifyAuthenticationResponse({
    response,
    expectedChallenge: ch.c,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: pk.id,
      publicKey: new Uint8Array(pk.publicKey),
      counter: Number(pk.counter),
      transports: pk.transports as AuthenticatorTransportFuture[],
    },
    requireUserVerification: true,
  }).catch(() => null);
  if (!v?.verified) return null;

  await prisma.passkey.update({
    where: { id: pk.id },
    data: { counter: BigInt(v.authenticationInfo.newCounter), lastUsedAt: new Date() },
  });
  return pk.user;
}
