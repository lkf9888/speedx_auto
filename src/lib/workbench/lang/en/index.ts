import { CUSTOMER } from "./customer";
import { LEDGER } from "./ledger";
import { ORDERS } from "./orders";
import { PARTS } from "./parts";
import { QUOTE } from "./quote";
import { SERVER } from "./server";
import { SHELL } from "./shell";

export const EN: Record<string, string> = { ...SERVER, ...QUOTE, ...PARTS, ...ORDERS, ...SHELL, ...CUSTOMER, ...LEDGER };
