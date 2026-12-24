# Keyword reference

Every word and phrase Internship AutoApply uses to recognize a question.
**Generated from the code by `npm run keywords`: don't edit by hand.**

How to read it:

- Questions are lowercased first, with accents and punctuation removed ("Prénom *" → `prenom`).
- A field matches a row when its question contains one of the **Triggers** and none of the **Blocked by** words.
- Rows are in priority order: the first matching row wins, so specific rows come before general ones.
- `(a / b)` means either word, `…` means anything in between, `[e/o]` means either letter,
  `s?` means the letter is optional, `#` means a number.
- Inside an Education or Work experience section, only that section's rows are used.

## Asked about someone else (checked before everything)

| Fills | Triggers | Blocked by |
|---|---|---|
| Co-op advisor name / email | `coop … (advis[e/o]r / coordinator / conseill…)`, `co op … (advis[e/o]r / coordinator / conseill…)`, `(advis[e/o]r / coordinator / conseill…) … coop`, `(advis[e/o]r / coordinator / conseill…) … co op` | – |
| Someone else's details (always left for you) | `advis[e/o]r`, `coordinator`, `supervisor`, `manager`, `references?`, `referee`, `referr(er / al / ed by)`, `who referred`, `emergency contact`, `next of kin`, `parent`, `guardian`, `spouse` | – |

## Education section

| Fills | Triggers | Blocked by |
|---|---|---|
| School start date | `start (date / month / year)`, `from`, `date from` | – |
| School end date | `end (date / month / year)`, `to`, `date to` | – |
| Co-op program questions | `(enrol… / registered / participat… / student) … coop`, `(enrol… / registered / participat… / student) … co op`, `coop (program / student)`, `co op (program / student)`, `(part of / required (by / for / as) / requirement (of / for) / mandatory) … (coop / program / curriculum / degree / studies)`, `(part of / required (by / for / as) / requirement (of / for) / mandatory) … (co op / program / curriculum / degree / studies)`, `required work term` | `which`, `what`, `how`, `when`, `not`, `letter`, `completed`, `previous` |
| Graduation date | `graduation`, `expected grad`, `date of graduation`, `completion date`, `date de fin d etudes` | – |
| Year of study | `year of study`, `current year`, `academic (year / standing)`, `year in (school / program)`, `annee d etudes` | – |
| GPA | `gpa`, `grade point`, `cumulative average`, `cgpa`, `moyenne` | – |
| Highest degree completed (left for you) | `(highest / completed / obtained / attained / earned) … (degree / education / diploma)`, `(degree / education / diploma) … (completed / obtained / attained / earned)` | – |
| Degree | `degree`, `diplome`, `level of education`, `education level` | – |
| Program / major | `major`, `program`, `field of study`, `discipline`, `area of study`, `specialization`, `concentration`, `programme`, `domaine d etudes` | `coop program`, `co op program` |
| School | `school`, `university`, `institution`, `college`, `ecole`, `universite`, `etablissement` | `high school`, `graduat` |

## Work experience section

| Fills | Triggers | Blocked by |
|---|---|---|
| I currently work here | `(currently / still / presently) (work / employ)`, `(current / present) (job / position / role / employer)`, `poste actuel` | `title`, `name`, `company`, `salary`, `not`, `contact` |
| Job description | `description`, `responsibilit`, `duties`, `accomplishment`, `achievement`, `taches` | – |
| Job start date | `start(ed)?(date / month / year)`, `start(ed)? (date / month / year)`, `from`, `date from`, `from date`, `date de debut` | `salary` |
| Job end date | `end(ed)?(date / month / year)`, `end(ed)? (date / month / year)`, `to`, `date to`, `to date`, `date de fin` | `salary` |
| Job title | `title`, `(position / role / poste)( held)?`, `intitule du poste` | `supervisor`, `manager s`, `reference` |
| Job location | `location`, `city`, `lieu`, `ville` | – |
| Employer | `company`, `employer`, `organi[s/z]ation`, `entreprise`, `employeur` | `phone`, `address`, `website`, `url`, `contact`, `supervisor`, `industry`, `type`, `size`, `province`, `country`, `postal`, `postcode`, `post code`, `zip`, `zipcode`, `zip code`, `why` |

## Languages section (one entry per spoken language)

| Fills | Triggers | Blocked by |
|---|---|---|
| I am fluent in this language (your Fluent setting) | `fluent in (this / the) language`, `i am fluent`, `native (speaker / language)`, `mother tongue`, `first language`, `langue maternelle` | `programming`, `coding`, `code`, `software`, `computer`, `technical`, `framework`, `scripting`, `langages? de programmation` |
| Overall level | `overall`, `general (level / proficiency)`, `global` | `programming`, `coding`, `code`, `software`, `computer`, `technical`, `framework`, `scripting`, `langages? de programmation` |
| Reading level | `read(ing)?`, `comprehension`, `lecture` | `programming`, `coding`, `code`, `software`, `computer`, `technical`, `framework`, `scripting`, `langages? de programmation` |
| Speaking level | `speak(ing)?`, `spoken`, `oral`, `conversation`, `parle`, `expression orale` | `programming`, `coding`, `code`, `software`, `computer`, `technical`, `framework`, `scripting`, `langages? de programmation` |
| Writing level | `writ(e / ing / ten)`, `ecrit`, `redaction` | `programming`, `coding`, `code`, `software`, `computer`, `technical`, `framework`, `scripting`, `langages? de programmation` |
| Level / proficiency (uses overall) | `proficien`, `fluency`, `level`, `competenc`, `abilit`, `skill`, `niveau`, `maitrise`, `assessment` | `programming`, `coding`, `code`, `software`, `computer`, `technical`, `framework`, `scripting`, `langages? de programmation` |
| Language | `languages?`, `langues?` | `programming`, `coding`, `code`, `software`, `computer`, `technical`, `framework`, `scripting`, `langages? de programmation` |

## Websites section (one entry per link)

| Fills | Triggers | Blocked by |
|---|---|---|
| Link (portfolio, GitHub, other links, then LinkedIn if the page has no LinkedIn box) | `url`, `website`, `web site`, `web address`, `link`, `adresse (web / url)`, `lien` | – |

## Everywhere else

| Fills | Triggers | Blocked by |
|---|---|---|
| Email | `email`, `e mail`, `courriel`, `adresse electronique`<br>or autocomplete=`email` | – |
| Prefix (Mr / Ms / Mx) | `(name )?prefix`, `salutation`, `title`, `civilite`, `courtesy title` | – |
| Preferred name | `preferred (first )?name`, `nickname`, `nom prefere`, `prenom usuel`, `goes by` | – |
| Pronouns | `pronoun` | – |
| Middle name (left blank) | `middle (name / initial)`<br>or autocomplete=`additional-name` | – |
| First name | `first name`, `given name`, `forename`, `prenom`, `first`<br>or autocomplete=`given-name` | `last`, `family` |
| Last name | `last name`, `family name`, `surname`, `nom de famille`, `nom`, `last`<br>or autocomplete=`family-name` | – |
| Full name | `(your / full / legal / applicant )?name`, `full name`, `legal name`, `nom complet`<br>or autocomplete=`name` | – |
| Phone country code | `country code`, `country phone code`, `dialing code`, `calling code`, `indicatif`<br>or autocomplete=`tel-country-code` | – |
| Phone type | `phone (device )?type`, `type of phone`, `device type` | – |
| Phone extension (left blank) | `extension`, `ext`<br>or autocomplete=`tel-extension` | – |
| Phone number | `phone`, `mobile`, `cell`, `telephone`, `tel`<br>or autocomplete=`tel`, `tel-national` | `type`, `device` |
| Address line 2 / apartment | `address line 2`, `address 2`, `apt`, `apartment`, `suite`, `unit`, `appartement`<br>or autocomplete=`address-line2` | – |
| Postal code | `postal`, `postcode`, `post code`, `zip`, `zipcode`, `zip code`, `code postal`<br>or autocomplete=`postal-code` | – |
| Street address | `address line 1`, `address 1`, `street`, `address`, `home address`, `mailing address`, `residential address`, `adresse`, `(current )?address`<br>or autocomplete=`street-address`, `address-line1` | `email`, `e mail`, `line 2`, `web`, `url`, `ip` |
| Preferred work location (left for you) | `preferred (work / job / office )?location`, `location preference`, `which (office / location / city)`, `preferred city` | – |
| Current location | `current (location / city)`, `where are you (currently )?(located / based)`, `location`, `city of residence` | – |
| City | `city`, `town`, `ville`, `municipality`<br>or autocomplete=`address-level2` | – |
| Province | `province`, `state`, `region`, `territory`<br>or autocomplete=`address-level1` | `united states`, `statement` |
| Immigration / permit status | `(citizenship / immigration / residency / work authori[s/z]ation) status`, `status in canada` | `(are / do / will) you` |
| Allowed to work in Canada | `authori[s/z]ed to (legally )?work`, `legally (entitled / authori[s/z]ed / able / eligible / permitted / allowed)`, `eligible to (legally )?work`, `eligib… to work`, `right to work`, `entitled to work` | – |
| Needs visa sponsorship | `sponsor` | – |
| Canadian citizen or permanent resident | `(are / do) you … (citizen / permanent resident)` | – |
| Citizenship | `citizenship`, `nationality`, `citoyennete`, `nationalite` | – |
| Country | `country`, `pays`<br>or autocomplete=`country`, `country-name` | `citizenship`, `authori[s/z]ed`, `code` |
| LinkedIn | `linkedin`, `linked in` | – |
| GitHub | `github`, `git hub` | – |
| Twitter / X, Facebook, Instagram… (left blank unless in your links) | `(twitter / x( twitter)? / facebook / instagram / tiktok / threads / mastodon / bluesky)( (url / profile / handle / account / username))?` | – |
| Portfolio / website | `portfolio`, `personal (web)?site`, `personal (web )?site`, `website`, `web site`, `blog`, `other (url / link)`, `site web`<br>or autocomplete=`url` | – |
| Available start date | `(earliest / available / availability) … start`, `start date`, `when can you start`, `date available`, `disponibilite` | – |
| Available end date | `latest end`, `end date`, `available until`, `finish date` | – |
| Work term length | `(term / internship / coop / work term) (length / duration)`, `(term / internship / co op / work term) (length / duration)`, `how many months`, `duration` | – |
| Expected pay (hourly only) | `salary`, `compensation`, `pay (rate / expectation)`, `hourly rate`, `wage`, `remuneration`, `salaire`, `desired pay` | – |
| Willing to relocate | `relocat` | `assist`, `reimburs`, `expens`, `support`, `package` |
| Work term (e.g. Summer 2027) | `which (work / coop / internship )?term`, `which (work / co op / internship )?term`, `(coop / internship / work) (term / season)`, `(co op / internship / work) (term / season)`, `what term` | `length`, `duration`, `how many`, `completed`, `previous` |
| Transgender question | `(are you / identify as / consider yourself) … trans(gender)?` | `lgbt`, `cisgender`, `not` |
| Gender / gender identity | `gender`, `sex`, `genre` | `transgender`, `orientation`, `same gender`, `at birth`, `lgbt` |
| Hispanic or Latino | `hispanic`, `latino` | `ethnicity`, `race` |
| Visible minority | `visible minorit`, `raciali[s/z]ed`, `minorite visible` | – |
| Ethnicity | `ethnic`, `race`, `racial` | – |
| Indigenous | `indigenous`, `aboriginal`, `first nations`, `autochtone` | – |
| Disability | `disabilit`, `handicap` | `accommodat` |
| Veteran | `veteran` | – |
| LGBTQ+ | `lgbt` | `ally`, `allies`, `network`, `resource`, `support`, `interested`, `join`, `not`, `women`, `minorit…`, `disabilit…` |
| 18 or older | `18 … (years / older / age / over)`, `(over / least / age of) 18` | `under`, `younger`, `18 months`, `hours` |
| Driver's license | `driver s?licen[c/s]e`, `driver s? licen[c/s]e`, `driving licen[c/s]e`, `permis de conduire` | `class`, `number`, `vehicle`, `car`, `expir` |
| Worked here before | `(have you / previously / ever) … (worked (for / at / here) / employed (by / at / here) / been an? employee)`, `former employee` | – |
| skills | `(type to / click to )?(add / list / enter )?(your / any )?((technical / key / relevant / core / professional) )?skills( and (tools / technologies / competencies))?( ( … ))?`, `competences( techniques)?` | – |
| How did you hear about us (uses Found via) | `how did you (hear / find / learn)`, `where did you (hear / find / see / learn)`, `referral source`, `source`, `comment avez vous` | – |
| Languages spoken (free-text box) | `languages? (spoken / you speak)`, `what languages`, `language skills`, `langues parlees` | `programming`, `coding`, `code`, `software`, `computer`, `technical`, `framework`, `scripting`, `langages? de programmation` |

## Other word lists

| List | What it does | Words |
|---|---|---|
| Work experience heading | Fields under it are filled per job | `(job / position / employer) #`, `experience`, `employment`, `work history`, `emplois?`, `professional history` |
| Education heading | Fields under it are filled per school | `education`, `academic`, `school`, `etudes`, `formation` |
| Minor heading | Ignored inside a section (doesn't start a new one) | `(from / to)( (date / month / year / actual / or / expected / anticipated / present / current))*`, `dates?`, `start( date)?`, `end( date)?`, `(entry )?#` |
| Question heading | A heading that is really a question doesn't start a section | `? *?`, `do`, `did`, `have`, `has`, `are`, `is`, `how`, `what`, `which`, `why`, `can`, `will`, `years of` |
| Someone else's details | With a person word above, these mean "not you" | `name`, `email`, `e mail`, `courriel`, `phone`, `telephone`, `mobile`, `contact`, `address` |
| Fields never filled | Site search, login, captcha… | `search`, `captcha`, `recaptcha`, `password`, `otp`, `verification code`, `coupon`, `promo`, `keyword` |
| Agreements | Checkboxes never ticked | `agree`, `consent`, `certify`, `acknowledge`, `accept`, `confirm`, `attest`, `declare`, `terms`, `privacy`, `subscribe`, `newsletter`, `alerts?` |
| Signatures | Any box with these is left for you | `signature`, `sign (here / below)`, `signed( by)?` |
| Agreeing | With these, a name or a Yes / No is left for you | `agree`, `consent`, `certify`, `acknowledge`, `attest`, `declare`, `i (hereby )?(accept / confirm / understand / authori[s/z]e)`, `you (hereby )?(accept / understand that / authori[s/z]e)`, `j accepte`, `je (consens / certifie / declare / confirme / comprends)` |
| "Add education" button | Pressed to add a second school | `add( an / another)? (education / school / degree)( entry)?` |
| "Add job" button | Pressed once per missing job | `add( an? / another / more / new)? ((work / professional / employment) )?(experience / job / employment / position / employer / history)( history / entry)?` |
| Placeholder options | Dropdown options that mean "nothing chosen" | `(please )?(select / choose / pick / selectionnez / choisir / choisissez)`, `none selected`, `no selection` |
| United States | A question naming it is about the US, not Canada | `united states`, `usa`, `u s a?`, `us` |
| Other countries | A question naming one is left for you | `united kingdom`, `uk`, `europe`, `european`, `eu`, `australia`, `india`, `france`, `germany`, `mexico`, `singapore` |

### "How did you hear about us?" fallbacks

If the site has no option named after your **Found via** choice, these are tried (marked yellow):

| Found via | Also accepted |
|---|---|
| LinkedIn | `Social Media`, `Social Network`, `Job Board`, `Online Job Board`, `Job Site`, `Internet` |
| Indeed | `Job Board`, `Online Job Board`, `Job Site`, `Job Posting`, `Internet` |
| Jobright | `Job Board`, `Online Job Board`, `Job Site`, `Job Posting`, `Internet` |
| Other | – |

### Saved answers (extra feature)

| List | Words |
|---|---|
| Never offered for saving: questions containing | `why`, `describe`, `tell us`, `explain`, `cover letter`, `signature`, `sign`, `signed`, `initials`, `today s date`, `todays date`, `date of (application / signature)`, `agree`, `consent`, `certify`, `acknowledge`, `accept`, `confirm`, `attest`, `declare`, `terms`, `privacy`, `subscribe`, `newsletter`, `password` |
| Never offered for saving: answers from | How did you hear about us (uses Found via), Expected pay (hourly only), Preferred work location (left for you), GPA, skills, School, Degree, Program / major, School start date, School end date, Graduation date, Job title, Employer, Job location, Job start date, Job end date, Job description, I currently work here |
| Left out of suggested keywords | `a`, `an`, `the`, `and`, `or`, `of`, `to`, `in`, `on`, `at`, `for`, `by`, `with`, `from`, `as`, `is`, `are`, `am`, `be`, `been`, `was`, `were`, `do`, `does`, `did`, `have`, `has`, `had`, `you`, `your`, `yours`, `we`, `our`, `us`, `i`, `my`, `me`, `it`, `its`, `this`, `that`, `these`, `those`, `any`, `all`, `please`, `select`, `choose`, `one`, `which`, `what`, `how`, `when`, `where`, `who`, `will`, `would`, `can`, `could`, `should`, `may`, `might`, `if`, `not`, `currently`, `now` |
