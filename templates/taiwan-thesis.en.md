<!-- Taiwan Thesis Template (English), based on the stable Chinese Taiwan Thesis template and adapted only where the English layout uses different settings. It keeps the compact generic figure/table examples and does not embed the embedded demonstration images. Digital mode contains no inserted blank pages; Print mode alone generates openright blank sheets automatically. It uses the English title page/titleback, Palatino-first 12 pt typography, LaTeX-equivalent leading, classicthesis chapter display, Roman front matter, Arabic main matter, Contents, List of Figures, List of Tables, numeric bibliography, and appendices. Replace every example field and paragraph. Select Mode → 臺灣論文 English, then choose Digital or Print. Layout, font size and fonts are kept in twthesis-settings below; the menus and A+/A− update it, so the thesis looks the same on any computer. This comment is not rendered. -->

```twthesis-settings
layout: digital
font-size: 12 pt
chinese-font: default
latin-font: default
```

```twthesis-titlepage
Laboratory: Master’s Thesis
Title: (Example) A Scanning Tunneling Spectroscopy Study of Local Electronic Structure on Low-Dimensional Surfaces
Author: Xiao-Ming Wang
Thesis Statement: A dissertation for the degree of
Degree: Master of Science
Department: Department of Physics
University: National Sun Yat-sen University
Date: July 2026
```

```twthesis-titleback
Laboratory: Master’s Thesis
Author: Xiao-Ming Wang
Title: (Example) A Scanning Tunneling Spectroscopy Study of Local Electronic Structure on Low-Dimensional Surfaces
Thesis Statement: A dissertation for the degree of
Degree: Master of Science
Copyright: July 2026
Supervisor: Prof. Advisor Name
Place: Kaohsiung, Taiwan
Time: July 2026
```

# Chinese Abstract

(Optional Chinese abstract example — replace this paragraph if required.) Write approximately 200–300 Chinese characters summarizing the research background, objectives, methods, major results, and conclusions. Citations use double brackets such as [[1]] or [[2, 3]]. Inline mathematics uses single dollar signs, for example $\alpha \approx 1.5$. This paragraph demonstrates layout only.

**Keywords:** keyword one, keyword two, keyword three, keyword four, keyword five

# Abstract

(Abstract example — please replace.) Write a 200–300 word summary of the research background, objective, methods, main results, and conclusions. Cite references with double brackets such as [[1]] or [[2, 3]]; they turn green and link to the bibliography. Inline mathematics uses single dollar signs, for example $\alpha \approx 1.5$. This paragraph demonstrates layout and features only.

**Keywords:** keyword one, keyword two, keyword three, keyword four, keyword five

# Acknowledgments

(Acknowledgments example — please replace.) Thank your supervisor for guidance, laboratory colleagues for assistance with experiments, data processing, and discussion, and your family and friends for their support.

```twthesis-toc
```

```twthesis-lof
```

```twthesis-lot
```

# Introduction

## Research Background

(Explain the research background and significance here.) The following sentences demonstrate citations: this topic has been studied extensively [[1, 2]] and has developed into several directions and methods [[3, 4]]. Replace the example discussion with your own argument; citation numbers correspond to the bibliography at the end.

### Related Literature Review (Subsection Example)

(This is a subsection example.) Review relevant prior work, such as the development of measurement techniques and analysis methods [[5–7]]. The table of contents automatically includes this level, for example 1.1.1.

## Research Objectives and Method Overview

(State the research objectives, hypotheses, and overall method here.) The following example shows a display equation enclosed by double dollar signs:

$$
\frac{dI}{dV}(V) = C_1 + C_2\,|V - V_0|^{\alpha} + M\,(V - V_0)
$$

Explain every symbol and the physical meaning of the equation here. You may cite the theoretical basis with [[3, 4]].

# Principles and Methods

## Measurement Principles

(Explain the physical principles of the measurement or analysis here.) To insert a figure, place the image first and write its caption on the following line. Number figures yourself, such as 2.1 or 2.2; the system adds them to the List of Figures automatically. Relevant background may cite [[8]].

![Figure placeholder](data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22520%22%20height%3D%22260%22%3E%3Crect%20width%3D%22520%22%20height%3D%22260%22%20fill%3D%22%23f0f0ee%22%20stroke%3D%22%23bbb%22%2F%3E%3Ctext%20x%3D%22260%22%20y%3D%22135%22%20font-size%3D%2220%22%20fill%3D%22%23888%22%20text-anchor%3D%22middle%22%20font-family%3D%22serif%22%3EFigure%20placeholder%3C%2Ftext%3E%3C%2Fsvg%3E)

**Figure 2.1:** (Figure-caption example.) Explain the content and main point of the figure here. Replace the path in parentheses with your own image file, for example `image/xxx.png`.

## Analysis Methods

(Explain the data-processing or analysis workflow here.) To insert a table, use Markdown table syntax and write the table caption on the next line. Number tables yourself, such as 2.1; the system adds them to the List of Tables automatically:

| Parameter | Condition A | Condition B |
| :--: | :--: | :--: |
| Item 1 | 9 | 9 |
| Item 2 | 13 | 11 |
| Item 3 | 15 | 15 |

**Table 2.1:** (Table-caption example.) Explain the columns and the meaning of the data here.

### Method Details (Subsection Example)

(Use an additional subsection to describe method details, parameter selection, or validation procedures.)

# Results and Discussion

## Main Results

(Present the main results here, supported by figures, tables, and citations such as [[9, 10]].)

## Discussion

(Discuss the physical meaning of the results, comparisons with previous work, and possible limitations [[11]].)

# Conclusion

## Research Summary

(Summarize the principal findings in several concise paragraphs.)

## Future Work

(Describe possible extensions and follow-up verification.)

# Bibliography

[1] Chhowalla, M. et al. The chemistry of two-dimensional layered transition metal dichalcogenide nanosheets. Nature Chemistry 5, 263–275 (2013).

[2] Manzeli, S. et al. 2D transition metal dichalcogenides. Nature Reviews Materials 2, 17033 (2017).

[3] Huang, H., Zhou, S. & Duan, W. Type-II Dirac fermions in the PtSe$_2$ class of TMDs. Physical Review B 94, 121117(R) (2016).

[4] Zhang, K. et al. Experimental evidence for type-II Dirac semimetal in PtSe$_2$. Physical Review B 96, 125102 (2017).

[5] Wiesendanger, R. Scanning Probe Microscopy and Spectroscopy. Cambridge University Press (1994).

[6] Tersoff, J. & Hamann, D. R. Theory of the scanning tunneling microscope. Physical Review B 31, 805–813 (1985).

[7] Zandvliet, H. J. W. & van Houselt, A. Scanning tunneling spectroscopy. Annual Review of Analytical Chemistry 2, 37–55 (2009).

[8] Binnig, G. & Rohrer, H. Scanning tunneling microscopy. Surface Science 126, 236–244 (1983).

[9] Feenstra, R. M. Tunneling spectroscopy of the (110) surface of direct-gap III-V semiconductors. Physical Review B 50, 4561 (1994).

[10] Savitzky, A. & Golay, M. J. E. Smoothing and differentiation of data by simplified least squares procedures. Analytical Chemistry 36, 1627–1639 (1964).

[11] Altshuler, B. L. & Aronov, A. G. Zero bias anomaly in tunnel resistance and electron-electron interaction. Solid State Communications 30, 115–117 (1979).

```twthesis-appendix
```

# Appendix A: Derivation or Supplementary Material (Example)

## A.1 Problem Definition

(Appendix example.) Appendix chapter numbers become A, B, C automatically, while sections become A.1, A.2, and so forth. Use appendices for detailed derivations, code explanations, calibration records, or supplementary data [[6]].

## A.2 Derivation (Equation Example)

Appendices can contain display equations as well:

$$
M_{\mu\nu} = -\frac{\hbar^2}{2m} \int_S \left( \psi^* \nabla\chi - \chi \nabla\psi^* \right) \cdot d\mathbf{S}
$$

# Appendix B: Other Supplementary Material (Example)

## B.1 Supplementary Item

(Second appendix example; the chapter letter becomes B automatically.) You may include an estimate such as $S_I = 4 k_B T / R$ or any additional material required by the thesis.

> Usage reminder: replace every example field and paragraph above with your own thesis. Write chapter titles directly without adding “Chapter N”; use `##` for sections and `###` for subsections. Numbering and contents are generated automatically. Citations use `[[1]]`, `[[2, 3]]`, or `[[5–7]]`; figure captions use `**Figure 2.1:** ...`; table captions use `**Table 2.1:** ...`; appendices follow the `twthesis-appendix` fence. The cover, name, supervisor, date, and abstracts are placeholders. Finally select Mode → 臺灣論文 English and your preferred layout.
