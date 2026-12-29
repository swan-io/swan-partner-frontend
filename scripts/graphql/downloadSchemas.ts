import { execSync } from "node:child_process";
import fs from "node:fs";
import {
  assertValidSchema,
  buildASTSchema,
  coerceInputLiteral,
  isInputType,
  isInterfaceType,
  Kind,
  parse,
  printSchema,
  typeFromAST,
  visit,
} from "graphql";
import path from "pathe";

// Schemas come from the Hive CDN: the gateway blocks introspection outside development (PEX-2112).
// Each graph has its own target, so its own CDN key and target id, set in `.env`.
const CDN_ENDPOINTS = ["https://cdn.graphql-hive.com", "https://cdn-mirror.graphql-hive.com"];

const schemas = [
  { name: "partner-admin", env: "SANDBOX_PARTNER_ADMIN" },
  { name: "partner", env: "LIVE_PARTNER" },
  { name: "unauthenticated", env: "LIVE_UNAUTHENTICATED" },
];

const fetchSdl = async (targetId: string, key: string) => {
  const errors: string[] = [];
  for (const endpoint of CDN_ENDPOINTS) {
    try {
      const response = await fetch(`${endpoint}/artifacts/v1/${targetId}/sdl`, {
        headers: { "X-Hive-CDN-Key": key },
      });
      if (response.ok) {
        return await response.text();
      }
      errors.push(`${endpoint}: HTTP ${response.status}`);
    } catch (error) {
      errors.push(`${endpoint}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(errors.join(", "));
};

// Hive keeps the SDL as published, but the gateway serves it with two changes. Applied here so
// the committed schemas describe what the API serves:
// - graphql 16 on the gateway drops an invalid default value (e.g. `= "PDF"` on an enum, until
//   account-statement removes it)
// - @graphql-tools/federation turns an interface with no implementation into an object type
const toServedSchema = (sdl: string) => {
  const document = parse(sdl);
  const schema = buildASTSchema(document, { assumeValidSDL: true });
  const served = visit(document, {
    InputValueDefinition: node => {
      const type = typeFromAST(schema, node.type);
      const isInvalidDefault =
        node.defaultValue != null &&
        (type == null ||
          !isInputType(type) ||
          coerceInputLiteral(node.defaultValue, type) === undefined);
      return isInvalidDefault ? { ...node, defaultValue: undefined } : undefined;
    },
    InterfaceTypeDefinition: node => {
      const type = schema.getType(node.name.value);
      return isInterfaceType(type) && schema.getPossibleTypes(type).length === 0
        ? { ...node, kind: Kind.OBJECT_TYPE_DEFINITION }
        : undefined;
    },
  });
  return buildASTSchema(served, { assumeValidSDL: true });
};

// Each schema is written on its own: one that can't be fetched keeps its committed file and
// doesn't stop the others.
const downloadSchema = async ({ name, env }: { name: string; env: string }) => {
  const key = process.env[`HIVE_CDN_KEY_${env}`];
  const targetId = process.env[`HIVE_TARGET_ID_${env}`];
  if (key == null || key === "" || targetId == null || targetId === "") {
    throw new Error(`set HIVE_CDN_KEY_${env} and HIVE_TARGET_ID_${env} in .env`);
  }
  const schema = toServedSchema(await fetchSdl(targetId, key));
  // Checked before writing, so an invalid schema keeps the committed file
  assertValidSchema(schema);
  fs.writeFileSync(path.join(__dirname, `dist/${name}-schema.gql`), printSchema(schema), "utf-8");
  execSync(
    `generate-schema-config scripts/graphql/dist/${name}-schema.gql scripts/graphql/dist/${name}-schema-config.json`,
  );
};

void Promise.allSettled(schemas.map(downloadSchema)).then(results => {
  const failed = results.flatMap((result, index) =>
    result.status === "rejected" ? [{ name: schemas[index]?.name, reason: result.reason }] : [],
  );
  failed.forEach(({ name, reason }) =>
    console.error(`${name}: ${reason instanceof Error ? reason.message : String(reason)}`),
  );
  if (failed.length > 0) {
    console.error(`Kept the committed schema for: ${failed.map(({ name }) => name).join(", ")}`);
    process.exitCode = 1;
  }
});
