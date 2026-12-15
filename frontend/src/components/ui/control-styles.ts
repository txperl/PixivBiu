// One rule for form controls (segmented, chips, filter fields): at rest they
// sit recessed in a tint of the ink; the chosen option, or a field that is set,
// is filled with the primary colour. Navigation's "current" keeps the secondary
// fill. Token: --control (styles/material-you.css).
export const CONTROL_REST = "bg-control";
export const CONTROL_SELECTED = "bg-primary font-medium text-primary-foreground";
