import forge from "node-forge";
import fs from "node:fs";
import { isIPv4 } from "node:net";
import { randomBytes, X509Certificate } from "node:crypto";
import os from "node:os";
const available = Object.values(os.networkInterfaces())
  .flat()
  .filter(
    (x) =>
      x.family === "IPv4" &&
      !x.internal &&
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address),
  )
  .map((x) => x.address);
const ip = process.argv[2];
if (!ip || !isIPv4(ip) || (!available.includes(ip) && ip !== "127.0.0.1")) {
  console.log("Choose this PC’s private IPv4 from", available);
  process.exit(1);
}
const dir = ip === "127.0.0.1" ? "data/cert-test" : "data";
fs.mkdirSync(dir, { recursive: true });
const { pki, md } = forge;
function issue(cn, issuer) {
  const keys = pki.rsa.generateKeyPair(2048),
    c = pki.createCertificate();
  c.publicKey = keys.publicKey;
  c.serialNumber = "01" + randomBytes(15).toString("hex");
  c.validity.notBefore = new Date(Date.now() - 300000);
  c.validity.notAfter = new Date(Date.now() + 86400000 * 180);
  c.setSubject([{ name: "commonName", value: cn }]);
  c.setIssuer(issuer ? issuer.c.subject.attributes : c.subject.attributes);
  c.setExtensions(
    issuer
      ? [
          { name: "basicConstraints", cA: false },
          { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
          { name: "extKeyUsage", serverAuth: true },
          { name: "subjectAltName", altNames: [{ type: 7, ip }] },
        ]
      : [
          {
            name: "basicConstraints",
            cA: true,
            pathLenConstraint: 0,
            critical: true,
          },
          {
            name: "keyUsage",
            keyCertSign: true,
            cRLSign: true,
            critical: true,
          },
        ],
  );
  c.sign(issuer?.keys.privateKey || keys.privateKey, md.sha256.create());
  return { keys, c };
}
const root = issue("Lantern local " + ip);
const leaf = issue(ip, root);
const pem = pki.certificateToPem(leaf.c),
  ca = pki.certificateToPem(root.c);
const x = new X509Certificate(pem),
  authority = new X509Certificate(ca);
if (!x.verify(authority.publicKey) || !x.checkIP(ip))
  throw Error("Certificate verification failed");
for (const f of ["key.pem", "cert.pem", "lantern-ca.crt"])
  if (fs.existsSync(dir + "/" + f))
    throw Error("Archive existing certificates first");
fs.writeFileSync(dir + "/key.pem", pki.privateKeyToPem(leaf.keys.privateKey), {
  mode: 0o600,
});
fs.writeFileSync(dir + "/cert.pem", pem);
fs.writeFileSync(dir + "/lantern-ca.crt", ca);
console.log(
  "Verified certificate for",
  ip,
  "CA fingerprint",
  authority.fingerprint256,
);
