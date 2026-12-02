/** @type {import('next').NextConfig} */
export default {
  // server/sales.js reads backend/*.gs at runtime, so ship them with the API route.
  outputFileTracingIncludes: { "/api/data": ["./backend/*.gs"] },
};
