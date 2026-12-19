import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";

console.log("Provider:", config.PROVIDER);
export const client = new Anthropic(config.PROVIDER_CONFIG);
