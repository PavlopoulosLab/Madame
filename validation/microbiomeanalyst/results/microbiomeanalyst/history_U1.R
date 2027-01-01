mbSet<-Init.mbSetObj()
mbSet<-SetModuleType(mbSet, "mdp")
mbSet<-ReadSampleTable(mbSet, "smokers_common_metadata.txt");
mbSet<-Read16STaxaTable(mbSet, "smokers_common_taxonomy.txt");
mbSet<-Read16SAbundData(mbSet, "smokers_common_counts.txt","text","Others/Not_specific","T","false");
mbSet<-SanityCheckData(mbSet, "text","sample","true");
mbSet<-SanityCheckSampleData(mbSet);
mbSet<-SetMetaAttributes(mbSet, "1")
mbSet<-PlotLibSizeView(mbSet, "norm_libsizes_0","png");
mbSet<-CreatePhyloseqObj(mbSet, "text","Others/Not_specific","F" , "false")
mbSet<-ApplyAbundanceFilter(mbSet, "prevalence", 0, 0.1);
mbSet<-ApplyVarianceFilter(mbSet, "iqr", 0.0);
mbSet<-GetLibscale(mbSet);
mbSet<-PerformNormalization(mbSet, "none", "colsum", "none", "false",1050);
mbSet<-PerformRNAseqDE(mbSet, "EdgeR",0.05,"smoker","NA","OTU",0.0, "null1", "null2");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_0.json","png" ,"EdgeR",1,"OTU", "Phylum",0.05);
mbSet<-PerformUnivarTest(mbSet, "smoker",0.05,"NA","OTU","nonpar", "nonsmoker", "smoker");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_1.json","png" ,"nonpar",1,"OTU", "Phylum",0.05);
mbSet<-PerformLinDAUni(mbSet, "smoker",0.05,"NA","OTU",0.0);
mbSet<-GenerateCompJson(mbSet, "comp_graphics_2.json","png" ,"linda",1,"OTU", "Phylum",0.05);
mbSet<-PlotAlphaData(mbSet, "filt","alpha_diver_0","Chao1","smoker","OTU", "default", "png");
mbSet<-PlotAlphaBoxData(mbSet, "alpha_diverbox_0","Chao1","smoker","default", "png");
mbSet<-PerformAlphaDiversityComp(mbSet, "tt","smoker","true");
mbSet<-PlotAlphaData(mbSet, "filt","alpha_diver_1","Shannon","smoker","OTU", "default", "png");
mbSet<-PlotAlphaBoxData(mbSet, "alpha_diverbox_1","Shannon","smoker","default", "png");
mbSet<-PerformAlphaDiversityComp(mbSet, "nonpar","smoker","true");
mbSet<-PerformBetaDiversity(mbSet, "beta_diver_0","PCoA","bray","expfac","smoker","none","OTU","Bacteroides","Shannon", "yes", "adonis", "png", default.dpi, "default", "true");
mbSet<-PCoA3D.Anal(mbSet, "PCoA","bray","OTU","expfac","smoker","Bacteroides","Shannon","beta_diver3d_0.json")
mbSet<-PerformCategoryComp(mbSet, "OTU", "adonis","bray","smoker","true");
mbSet<-PerformNormalization(mbSet, "none", "none", "none", "false",1050);
mbSet<-PerformRNAseqDE(mbSet, "linda",0.05,"smoker","NA","OTU",0.0, "nonsmoker", "smoker");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_3.json","png" ,"linda",1,"OTU", "Phylum",0.05);
mbSet<-PerformUnivarTest(mbSet, "smoker",0.05,"NA","OTU","tt", "nonsmoker", "smoker");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_4.json","png" ,"tt",1,"OTU", "Phylum",0.05);
mbSet<-PerformNormalization(mbSet, "none", "none", "clr", "false",1050);
mbSet<-PerformRNAseqDE(mbSet, "tt",0.05,"smoker","NA","OTU",0.0, "nonsmoker", "smoker");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_5.json","png" ,"tt",1,"OTU", "Phylum",0.05);
mbSet<-PerformUnivarTest(mbSet, "smoker",0.05,"NA","OTU","tt", "nonsmoker", "smoker");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_6.json","png" ,"tt",1,"OTU", "Phylum",0.05);
