mk() { echo "$2" > "design/$1.json"; }
mk A '{"main":{"name":"diagnosis","type":"categorical","reference":"Control"},"covariates":[{"name":"age","type":"numeric"},{"name":"sex","type":"categorical"}],"standardise":true,"coef":"diagnosisIBD"}'
mk B '{"main":{"name":"age","type":"numeric"},"covariates":[{"name":"sex","type":"categorical"}],"standardise":true,"coef":"age"}'
mk C '{"main":{"name":"subtype","type":"categorical","reference":"Control"},"covariates":[{"name":"age","type":"numeric"}],"standardise":true,"coef":"subtypeCD"}'
mk D '{"main":{"name":"side","type":"categorical","reference":"Left"},"covariates":[],"block":"subject","standardise":true,"coef":"sideRight"}'
