import {
  CreatePatientSetRequestSchema,
  ExportPatientSetsQuerySchema,
  PatientSetBundleSchema,
  PatientSetFilterSchema,
} from "@app/shared";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  createPatientSet,
  exportPatientSets,
  getPatientSet,
  importPatientSets,
  listFacets,
  listPatientSets,
  previewPatientSet,
} from "../patient-sets/index.js";

/**
 * Patient sets are named case filters. There are no accounts, so every set is
 * readable and usable by anyone; `preview` scores a draft filter before it is
 * saved, and export/import move sets between installations as a JSON bundle.
 *
 * The literal paths are registered before `/:id` so they are not read as ids.
 */
export const patientSetRoutes = new Hono()
  .get("/", (c) => c.json(listPatientSets()))
  .get("/facets", (c) => c.json(listFacets()))
  .get("/export", zValidator("query", ExportPatientSetsQuerySchema), (c) => {
    const { id } = c.req.valid("query");

    return c.json(exportPatientSets(id === undefined ? undefined : [id].flat()));
  })
  .post("/import", zValidator("json", PatientSetBundleSchema), (c) =>
    c.json(importPatientSets(c.req.valid("json"))),
  )
  .post("/preview", zValidator("json", PatientSetFilterSchema), (c) =>
    c.json(previewPatientSet(c.req.valid("json"))),
  )
  .post("/", zValidator("json", CreatePatientSetRequestSchema), (c) =>
    c.json(createPatientSet(c.req.valid("json")), 201),
  )
  .get("/:id", (c) => {
    const set = getPatientSet(c.req.param("id"));

    return set === undefined ? c.json({ error: "Patient set not found" }, 404) : c.json(set);
  });
