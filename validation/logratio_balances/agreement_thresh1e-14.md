### dietswap: two groups, binomial, n = 38, 60 taxa (1770 log-ratios), 10-fold CV, cv.glmnet measure: Binomial Deviance
- λ path: 100 values in both, max relative difference 5.9e-15
- cvm / cvsd over the path: MADAME vs coda_glmnet (glmnet thresh 1e-7) max |diff| 1.8e-03 / 9.6e-04; MADAME vs glmnet thresh 1e-14 2.1e-06 / 6.6e-07 (median 1.1e-07); glmnet 1e-7 vs 1e-14 itself 1.8e-03
- lambda.min index: coda_glmnet 100, tight 100, MADAME 100; lambda.1se index: coda_glmnet 45, tight 46, MADAME 46
- signature (lambda.1se): coda_glmnet 21 taxa, MADAME 21, same taxa: TRUE (vs tight: TRUE); max |diff| of normalised coefficients vs coda_glmnet 5.6e-03, vs tight 3.5e-07
- signature at lambda.min (vs tight): 27 vs 27 taxa, same taxa: TRUE, max |diff| normalised coefficients 1.0e-04
- intercept 0.245464 vs 0.263581; apparent AUC 1.000000 vs 1.000000; out-of-fold AUC at lambda.1se 0.966387 vs 0.966387; max |diff| linear predictor 1.3e-01, out-of-fold predictor 1.5e-01 (different λ index, see above)

### smokers: two groups, binomial, n = 73, 60 taxa (1770 log-ratios), 10-fold CV, cv.glmnet measure: Binomial Deviance
- λ path: 100 values in both, max relative difference 6.2e-15
- cvm / cvsd over the path: MADAME vs coda_glmnet (glmnet thresh 1e-7) max |diff| 7.2e-03 / 1.0e-03; MADAME vs glmnet thresh 1e-14 3.1e-06 / 9.5e-07 (median 5.5e-08); glmnet 1e-7 vs 1e-14 itself 7.2e-03
- lambda.min index: coda_glmnet 31, tight 31, MADAME 31; lambda.1se index: coda_glmnet 1, tight 1, MADAME 1
- signature (lambda.1se): coda_glmnet 0 taxa, MADAME 0, same taxa: TRUE (vs tight: TRUE); max |diff| of normalised coefficients vs coda_glmnet 0.0e+00, vs tight 0.0e+00
- signature at lambda.min (vs tight): 24 vs 24 taxa, same taxa: TRUE, max |diff| normalised coefficients 9.2e-06
- intercept 0.027399 vs 0.027399; apparent AUC 0.500000 vs 0.500000; out-of-fold AUC at lambda.1se 0.328829 vs 0.500000; max |diff| linear predictor 1.0e-17, out-of-fold predictor 1.8e-04

### ibd_auc: two groups, binomial, n = 50, 60 taxa (1770 log-ratios), 5-fold CV, cv.glmnet measure: AUC
- λ path: 100 values in both, max relative difference 7.5e-15
- cvm / cvsd over the path: MADAME vs coda_glmnet (glmnet thresh 1e-7) max |diff| 3.3e-16 / 3.6e-16; MADAME vs glmnet thresh 1e-14 3.3e-16 / 3.6e-16 (median 0.0e+00); glmnet 1e-7 vs 1e-14 itself 0.0e+00
- lambda.min index: coda_glmnet 2, tight 2, MADAME 2; lambda.1se index: coda_glmnet 2, tight 2, MADAME 2
- signature (lambda.1se): coda_glmnet 4 taxa, MADAME 4, same taxa: TRUE (vs tight: TRUE); max |diff| of normalised coefficients vs coda_glmnet 3.5e-04, vs tight 3.1e-07
- signature at lambda.min (vs tight): 4 vs 4 taxa, same taxa: TRUE, max |diff| normalised coefficients 2.2e-05
- intercept 0.105473 vs 0.105510; apparent AUC 1.000000 vs 1.000000; out-of-fold AUC at lambda.1se 0.578526 vs 0.578526; max |diff| linear predictor 5.3e-05, out-of-fold predictor 2.1e-04

### ibd_gauss: log(calprotectin), gaussian, n = 50, 60 taxa (1770 log-ratios), 10-fold CV, cv.glmnet measure: Mean-squared Error
- λ path: 100 values in both, max relative difference 6.6e-15
- cvm / cvsd over the path: MADAME vs coda_glmnet (glmnet thresh 1e-7) max |diff| 6.5e-03 / 3.8e-03; MADAME vs glmnet thresh 1e-14 2.7e-06 / 1.5e-06 (median 9.3e-08); glmnet 1e-7 vs 1e-14 itself 6.5e-03
- lambda.min index: coda_glmnet 43, tight 43, MADAME 43; lambda.1se index: coda_glmnet 35, tight 35, MADAME 35
- signature (lambda.1se): coda_glmnet 16 taxa, MADAME 16, same taxa: TRUE (vs tight: TRUE); max |diff| of normalised coefficients vs coda_glmnet 1.4e-03, vs tight 1.8e-07
- signature at lambda.min (vs tight): 16 vs 16 taxa, same taxa: TRUE, max |diff| normalised coefficients 2.0e-05
- intercept 5.115711 vs 5.117124; apparent R² 0.907499 vs 0.907536; out-of-fold correlation at lambda.1se 0.901617 vs 0.901502; max |diff| linear predictor 2.6e-03, out-of-fold predictor 3.8e-03

