# Gamma and beta functions behind the P values

`app/src/lib/stats/special.ts` was written from the formulas of the NIST Digital Library of Mathematical Functions. It is compared here with R 4.6.2 (`pbeta`, `pgamma`, `lgamma`, `pnorm`, `pt`, `pf`) at 511 points, from everyday to extreme arguments.

| Function | Largest difference | Largest relative difference |
|---|---|---|
| log gamma | 2e-15 | 1e-14 |
| incomplete beta | 4e-10 | 7e-10 |
| incomplete gamma, lower and upper tail | 7e-11 | 1e-10 |
| normal, two-sided, down to P = 1e-299 | 1e-15 | 8e-15 |
| t, two-sided | 2e-12 | 5e-12 |
| F, upper tail | 2e-12 | 5e-12 |

The largest differences occur at parameters of 100,000, where logarithms of very large numbers are subtracted.

Repeat: `Rscript reference.R`, then the command in the first lines of `compare.ts`.
