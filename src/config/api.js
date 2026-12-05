const defaultApiUrl = import.meta.env.DEV
  ? "http://localhost:3001"
  : "https://shred-ai-us.onrender.com";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL?.trim() ||
  defaultApiUrl
).replace(/\/+$/, "");

export default API_BASE_URL;