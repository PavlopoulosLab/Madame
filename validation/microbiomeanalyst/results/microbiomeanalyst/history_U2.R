mbSet<-Init.mbSetObj()
mbSet<-SetModuleType(mbSet, "mdp")
mbSet<-ReadSampleTable(mbSet, "smokers_unfiltered_metadata.txt");
mbSet<-Read16STaxaTable(mbSet, "smokers_unfiltered_taxonomy.txt");
mbSet<-Read16SAbundData(mbSet, "smokers_unfiltered_counts.txt","text","Others/Not_specific","T","false");
mbSet<-SanityCheckData(mbSet, "text","sample","true");
mbSet<-SanityCheckSampleData(mbSet);
mbSet<-SetMetaAttributes(mbSet, "1")
mbSet<-PlotLibSizeView(mbSet, "norm_libsizes_0","png");
mbSet<-CreatePhyloseqObj(mbSet, "text","Others/Not_specific","F" , "false")
smpl.nm.vec <- c("ESC_1_1_OPL_279586","ESC_1_10_OPL_279642","ESC_1_11_OPL_279583","ESC_1_12_OPL_279415","ESC_1_13_OPL_279467","ESC_1_14_OPL_279594","ESC_1_15_OPL_279496","ESC_1_17_OPL_279551","ESC_1_18_OPL_279446","ESC_1_19_OPL_279430","ESC_1_20_OPL_279671","ESC_1_20a_OPL_279437","ESC_1_21_OPL_279436","ESC_1_22_OPL_279645","ESC_1_23_OPL_279686","ESC_1_23a_OPL_279473","ESC_1_24_OPL_279654","ESC_1_25_OPL_279576","ESC_1_26_OPL_279470","ESC_1_27_OPL_279450","ESC_1_28_OPL_279617","ESC_1_29_OPL_279486","ESC_1_3_OPL_279526","ESC_1_30_OPL_279456","ESC_1_31_OPL_279464","ESC_1_32_OPL_279633","ESC_1_33_OPL_279468","ESC_1_34_OPL_279562","ESC_1_35_OPL_279687","ESC_1_36_OPL_279674","ESC_1_37_OPL_279622","ESC_1_39_OPL_279608","ESC_1_4_OPL_279685","ESC_1_40_OPL_279667","ESC_1_42_OPL_279703","ESC_1_43_OPL_279611","ESC_1_44_OPL_279532","ESC_1_45_OPL_279704","ESC_1_46_OPL_279623","ESC_1_47_OPL_279646","ESC_1_48_OPL_279572","ESC_1_49_OPL_279522","ESC_1_5_OPL_279518","ESC_1_50_OPL_279499","ESC_1_51_OPL_279500","ESC_1_52_OPL_279433","ESC_1_53_OPL_279544","ESC_1_54_OPL_279614","ESC_1_55_OPL_279670","ESC_1_55a_OPL_279678","ESC_1_56_OPL_279540","ESC_1_57_OPL_279441","ESC_1_58_OPL_279556","ESC_1_59_OPL_279417","ESC_1_6_OPL_279475","ESC_1_60_OPL_279582","ESC_1_61_OPL_279525","ESC_1_62_OPL_279669","ESC_1_63_OPL_279420","ESC_1_64_OPL_279491","ESC_1_65_OPL_279620","ESC_1_67_OPL_279621","ESC_1_68_OPL_279566","ESC_1_69_OPL_279699","ESC_1_70_OPL_279570","ESC_1_71_OPL_279661","ESC_1_72_OPL_279581","ESC_1_9a_OPL_279644")
mbSet<-UpdateSampleItems(mbSet);
mbSet<-ApplyAbundanceFilter(mbSet, "prevalence", 1, 0.1);
mbSet<-ApplyVarianceFilter(mbSet, "iqr", 0.0);
mbSet<-GetLibscale(mbSet);
mbSet<-PerformNormalization(mbSet, "none", "colsum", "none", "false",1038);
mbSet<-PerformRNAseqDE(mbSet, "EdgeR",0.05,"smoker","NA","OTU",0.0, "null1", "null2");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_0.json","png" ,"EdgeR",1,"OTU", "Phylum",0.05);
mbSet<-PerformUnivarTest(mbSet, "smoker",0.05,"NA","Genus","nonpar", "nonsmoker", "smoker");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_1.json","png" ,"nonpar",1,"Genus", "Phylum",0.05);
mbSet<-PerformLinDAUni(mbSet, "smoker",0.05,"NA","Genus",0.0);
mbSet<-GenerateCompJson(mbSet, "comp_graphics_2.json","png" ,"linda",1,"Genus", "Phylum",0.05);
mbSet<-PlotAlphaData(mbSet, "filt","alpha_diver_0","Chao1","smoker","OTU", "default", "png");
mbSet<-PlotAlphaBoxData(mbSet, "alpha_diverbox_0","Chao1","smoker","default", "png");
mbSet<-PerformAlphaDiversityComp(mbSet, "tt","smoker","true");
mbSet<-PlotAlphaData(mbSet, "filt","alpha_diver_1","Shannon","smoker","Genus", "default", "png");
mbSet<-PlotAlphaBoxData(mbSet, "alpha_diverbox_1","Shannon","smoker","default", "png");
mbSet<-PerformAlphaDiversityComp(mbSet, "nonpar","smoker","true");
mbSet<-PerformBetaDiversity(mbSet, "beta_diver_0","PCoA","bray","expfac","smoker","none","OTU","","Shannon", "yes", "adonis", "png", default.dpi, "default", "true");
mbSet<-PCoA3D.Anal(mbSet, "PCoA","bray","OTU","expfac","smoker","","Shannon","beta_diver3d_0.json")
mbSet<-PerformCategoryComp(mbSet, "OTU", "adonis","bray","smoker","true");
mbSet<-PerformBetaDiversity(mbSet, "beta_diver_1","PCoA","bray","expfac","smoker","none","Genus","Abiotrophia","Shannon", "yes", "adonis", "png", default.dpi, "default", "true");
mbSet<-PCoA3D.Anal(mbSet, "PCoA","bray","Genus","expfac","smoker","Abiotrophia","Shannon","beta_diver3d_1.json")
mbSet<-PerformCategoryComp(mbSet, "Genus", "adonis","bray","smoker","true");
mbSet<-PerformNormalization(mbSet, "none", "none", "clr", "false",1038);
mbSet<-PerformRNAseqDE(mbSet, "linda",0.05,"smoker","NA","OTU",0.0, "nonsmoker", "smoker");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_3.json","png" ,"linda",1,"OTU", "Phylum",0.05);
mbSet<-PerformUnivarTest(mbSet, "smoker",0.05,"NA","Genus","tt", "nonsmoker", "smoker");
mbSet<-PerformUnivarTest(mbSet, "smoker",0.05,"NA","Genus","tt", "nonsmoker", "smoker");
mbSet<-PerformUnivarTest(mbSet, "smoker",0.05,"NA","Genus","tt", "nonsmoker", "smoker");
mbSet<-GenerateCompJson(mbSet, "comp_graphics_6.json","png" ,"tt",1,"Genus", "Phylum",0.05);
mbSet<-PerformLinDAUni(mbSet, "smoker",0.05,"NA","Genus",0.0);
mbSet<-GenerateCompJson(mbSet, "comp_graphics_7.json","png" ,"linda",1,"Genus", "Phylum",0.05);
mbSet<-PlotAlphaData(mbSet, "filt","alpha_diver_2","Shannon","smoker","OTU", "default", "png");
mbSet<-PlotAlphaBoxData(mbSet, "alpha_diverbox_2","Shannon","smoker","default", "png");
mbSet<-PerformAlphaDiversityComp(mbSet, "nonpar","smoker","true");
mbSet<-PlotAlphaData(mbSet, "filt","alpha_diver_3","Shannon","smoker","Genus", "default", "png");
mbSet<-PlotAlphaBoxData(mbSet, "alpha_diverbox_3","Shannon","smoker","default", "png");
mbSet<-PerformAlphaDiversityComp(mbSet, "nonpar","smoker","true");
mbSet<-PerformBetaDiversity(mbSet, "beta_diver_2","PCoA","bray","expfac","smoker","none","OTU","","Shannon", "yes", "adonis", "png", default.dpi, "default", "true");
mbSet<-PCoA3D.Anal(mbSet, "PCoA","bray","OTU","expfac","smoker","","Shannon","beta_diver3d_2.json")
mbSet<-PerformCategoryComp(mbSet, "OTU", "adonis","bray","smoker","true");
mbSet<-PerformBetaDiversity(mbSet, "beta_diver_3","PCoA","bray","expfac","smoker","none","Genus","Actinomyces","Shannon", "yes", "adonis", "png", default.dpi, "default", "true");
mbSet<-PCoA3D.Anal(mbSet, "PCoA","bray","Genus","expfac","smoker","Actinomyces","Shannon","beta_diver3d_3.json")
mbSet<-PerformCategoryComp(mbSet, "Genus", "adonis","bray","smoker","true");
