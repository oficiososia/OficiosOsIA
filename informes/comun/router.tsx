// Sustituye a react-router-dom dentro de los informes: todo el real menos Link, que en el panel no
// lleva a ninguna parte (las rutas son del admin del cliente). La página va dentro de un MemoryRouter.
export * from "react-router-dom";
export { Link } from "./ui";
