// Lee el Excel en línea cada 30 minutos (hora UTC; corre en minuto 0 y 30 de cada hora)
import { sincronizarExcel } from "../lib/sincronizar.mjs";

export default async () => {
  const r = await sincronizarExcel("automático");
  console.log("Excel:", JSON.stringify(r));
};

export const config = { schedule: "*/30 * * * *" };
