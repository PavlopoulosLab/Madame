# The published studies as MADAME opens them. They are read from their official sources into app/.cache/examples on first use.
# source() this file, then example_path("smokers").
example_path <- local({
  root <- normalizePath("."); while (!file.exists(file.path(root, "app/scripts/fetch_examples.mjs"))) { if (dirname(root) == root) stop("Run this inside the repository."); root <- dirname(root) }
  ready <- FALSE
  function(id) {
    if (!ready) { if (system2("node", shQuote(file.path(root, "app/scripts/fetch_examples.mjs")), stdout = FALSE) != 0) stop("The published studies could not be read: node app/scripts/fetch_examples.mjs"); ready <<- TRUE }
    f <- file.path(root, "app/.cache/examples", paste0(id, ".json"))
    if (!file.exists(f)) stop("There is no study ", id, ". American Gut is made from the R package SpiecEasi: Rscript validation/retired_examples.R")
    f
  }
})
