# Strength and P of the check for uneven fields against cor.test on ranks and chisq.test. Rscript field_alarms.R OUT.tsv
d <- read.delim(commandArgs(TRUE)[1], header=FALSE, colClasses=c("integer","character","integer","numeric","numeric","character")); e <- c(); perm <- c()
for(i in seq_len(nrow(d))){v<-strsplit(d$V6[i],",")[[1]];g<-c(rep(0,d$V3[i]),rep(1,length(v)-d$V3[i]))
 if(d$V2[i]=="num"){t<-cor.test(rank(as.numeric(v)),g);e<-rbind(e,c(abs(t$estimate)-d$V4[i],t$p.value-d$V5[i]))}
 else{tb<-table(v,g);x<-suppressWarnings(chisq.test(tb,correct=FALSE));N<-sum(tb);X<-unname(x$statistic);p<-pchisq(X*(N-1)/N,nrow(tb)-1,lower.tail=FALSE)
  if(min(x$expected)<5){set.seed(1);q<-chisq.test(tb,simulate.p.value=TRUE,B=20000)$p.value;perm<-rbind(perm,c(q,d$V5[i]));e<-rbind(e,c(sqrt(X/N)-d$V4[i],0))}else e<-rbind(e,c(sqrt(X/N)-d$V4[i],p-d$V5[i]))}}
cat("n",nrow(d),"max diff strength",max(abs(e[,1])),"p",max(abs(e[,2])),"\npermuted",nrow(perm),"largest gap",max(abs(perm[,1]-perm[,2])),"\n")
