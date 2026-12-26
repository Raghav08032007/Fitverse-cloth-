import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowRight, BookmarkPlus, Languages, Sparkles, Users } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, translator, type SizeCategory, type Translation, type WornFit, type WornSize } from '../lib/api'
import { cn } from '../lib/cn'
import { DepthButton } from './buttons/DepthButton'
import { categoryName, locale, useCommon, useT, words } from '../lib/i18n'
import { useToast } from './Toast'

const W = words({
  en: { sureProduct: 'Size <b>{size}</b> should fit you in the {product}.', sureBrand: 'Size <b>{size}</b> should fit you at {brand}.',
    between: "Size <b>{size}</b>, or <b>{alt}</b> if you're between sizes.", fromCharts: "From both brands' real garment measurements",
    shoppers: 'and {n} shoppers who wear both', scanBetter: 'A Body Scan is more exact: it measures you, instead of going by a size you wear.',
    standard: 'Standard sizes (XS–3XL)', standardShort: 'Standard', failed: "That didn't work. Try again.", savedToast: 'Saved to My sizes', notSaved: "That didn't save.",
    title: 'Know your size in another brand?', lead: "Tell us a size that fits you somewhere else, and we'll work out yours.",
    leadAt: "Tell us a size that fits you somewhere else, and we'll work out yours at {brand}.", savedSizes: 'Your saved sizes', useMine: 'Use my {size} at {brand}',
    known: 'Brand you know', choose: 'Choose a brand', kind: 'Kind of garment', wear: 'Size you wear there', how: 'How does it fit you?',
    groupFitverse: 'Brands on FitVerse', groupPublished: "Brands' own size charts", fromPublished: "From {brand}'s published size chart ({title}), copied {date}",
    'fit.good': 'Fits well', 'fit.small': 'A bit tight', 'fit.large': 'A bit loose', findAt: 'Find my size at', forA: 'For a', find: 'Find my size', save: 'Save to My sizes' },
  ta: { sureProduct: '{product}-இல் சைஸ் <b>{size}</b> உங்களுக்குப் பொருந்தும்.', sureBrand: '{brand}-இல் சைஸ் <b>{size}</b> உங்களுக்குப் பொருந்தும்.',
    between: 'சைஸ் <b>{size}</b>; இரண்டு சைஸ்களுக்கு இடையில் இருந்தால் <b>{alt}</b>.', fromCharts: 'இரண்டு பிராண்டுகளின் உண்மையான ஆடை அளவுகளிலிருந்து',
    shoppers: 'மற்றும் இரண்டையும் அணியும் {n} வாங்குபவர்களிடமிருந்து', scanBetter: 'பாடி ஸ்கேன் இன்னும் துல்லியமானது: நீங்கள் அணியும் சைஸை வைத்து அல்ல, உங்களையே அளக்கிறது.',
    standard: 'நிலையான சைஸ்கள் (XS–3XL)', standardShort: 'நிலையான', failed: 'அது வேலை செய்யவில்லை. மீண்டும் முயலவும்.', savedToast: 'என் சைஸ்களில் சேமிக்கப்பட்டது', notSaved: 'சேமிக்க முடியவில்லை.',
    title: 'வேறு பிராண்டில் உங்கள் சைஸ் தெரியுமா?', lead: 'வேறு இடத்தில் உங்களுக்குப் பொருந்தும் சைஸைச் சொல்லுங்கள்; உங்கள் சைஸைக் கணக்கிடுவோம்.',
    leadAt: 'வேறு இடத்தில் உங்களுக்குப் பொருந்தும் சைஸைச் சொல்லுங்கள்; {brand}-இல் உங்கள் சைஸைக் கணக்கிடுவோம்.', savedSizes: 'நீங்கள் சேமித்த சைஸ்கள்', useMine: '{brand}-இல் என் {size}-ஐப் பயன்படுத்து',
    known: 'உங்களுக்குத் தெரிந்த பிராண்ட்', choose: 'பிராண்டைத் தேர்ந்தெடுங்கள்', kind: 'ஆடை வகை', wear: 'அங்கே நீங்கள் அணியும் சைஸ்', how: 'அது உங்களுக்கு எப்படிப் பொருந்துகிறது?',
    groupFitverse: 'FitVerse-இல் உள்ள பிராண்டுகள்', groupPublished: 'பிராண்டுகளின் சொந்த சைஸ் அட்டவணைகள்', fromPublished: '{brand} வெளியிட்ட சைஸ் அட்டவணையிலிருந்து ({title}), {date} அன்று நகலெடுத்தது',
    'fit.good': 'நன்றாகப் பொருந்துகிறது', 'fit.small': 'கொஞ்சம் இறுக்கம்', 'fit.large': 'கொஞ்சம் தளர்வு', findAt: 'எந்த பிராண்டில் சைஸ் வேண்டும்?', forA: 'ஆடை வகை', find: 'என் சைஸைக் கண்டுபிடி', save: 'என் சைஸ்களில் சேமி' },
  hi: { sureProduct: '{product} में साइज़ <b>{size}</b> आप पर फ़िट होना चाहिए।', sureBrand: '{brand} में साइज़ <b>{size}</b> आप पर फ़िट होना चाहिए।',
    between: 'साइज़ <b>{size}</b>, या अगर आप दो साइज़ के बीच हैं तो <b>{alt}</b>।', fromCharts: 'दोनों ब्रांड्स के असली कपड़ों के नाप से',
    shoppers: 'और दोनों पहनने वाले {n} खरीदारों से', scanBetter: 'बॉडी स्कैन ज़्यादा सटीक है: यह आपके पहने साइज़ के बजाय आपको नापता है।',
    standard: 'स्टैंडर्ड साइज़ (XS–3XL)', standardShort: 'स्टैंडर्ड', failed: 'यह नहीं हो पाया। फिर कोशिश करें।', savedToast: 'मेरे साइज़ में सेव हो गया', notSaved: 'सेव नहीं हो पाया।',
    title: 'किसी दूसरे ब्रांड में अपना साइज़ पता है?', lead: 'बताइए कि कहीं और कौन-सा साइज़ आप पर फ़िट होता है, हम आपका साइज़ निकाल देंगे।',
    leadAt: 'बताइए कि कहीं और कौन-सा साइज़ आप पर फ़िट होता है, हम {brand} में आपका साइज़ निकाल देंगे।', savedSizes: 'आपके सेव किए साइज़', useMine: '{brand} का मेरा {size} इस्तेमाल करें',
    known: 'जो ब्रांड आप जानते हैं', choose: 'ब्रांड चुनें', kind: 'कपड़े का प्रकार', wear: 'वहाँ आप कौन-सा साइज़ पहनते हैं', how: 'यह आप पर कैसा फ़िट होता है?',
    groupFitverse: 'FitVerse पर ब्रांड', groupPublished: 'ब्रांड्स के अपने साइज़ चार्ट', fromPublished: '{brand} के छपे साइज़ चार्ट ({title}) से, {date} को कॉपी किया',
    'fit.good': 'अच्छा फ़िट', 'fit.small': 'थोड़ा तंग', 'fit.large': 'थोड़ा ढीला', findAt: 'किस ब्रांड में साइज़ चाहिए?', forA: 'कपड़े का प्रकार', find: 'मेरा साइज़ ढूँढें', save: 'मेरे साइज़ में सेव करें' },
  te: { sureProduct: '{product}లో సైజు <b>{size}</b> మీకు సరిపోతుంది.', sureBrand: '{brand}లో సైజు <b>{size}</b> మీకు సరిపోతుంది.',
    between: 'సైజు <b>{size}</b>; రెండు సైజుల మధ్య ఉంటే <b>{alt}</b>.', fromCharts: 'రెండు బ్రాండ్‌ల అసలు దుస్తుల కొలతల నుండి',
    shoppers: 'మరియు రెండూ ధరించే {n} మంది కొనుగోలుదారుల నుండి', scanBetter: 'బాడీ స్కాన్ ఇంకా ఖచ్చితమైనది: మీరు ధరించే సైజుతో కాకుండా, మిమ్మల్నే కొలుస్తుంది.',
    standard: 'ప్రామాణిక సైజులు (XS–3XL)', standardShort: 'ప్రామాణిక', failed: 'అది పని చేయలేదు. మళ్ళీ ప్రయత్నించండి.', savedToast: 'నా సైజులలో సేవ్ అయింది', notSaved: 'సేవ్ కాలేదు.',
    title: 'వేరే బ్రాండ్‌లో మీ సైజు తెలుసా?', lead: 'వేరే చోట మీకు సరిపోయే సైజు చెప్పండి; మీ సైజును మేము లెక్కిస్తాము.',
    leadAt: 'వేరే చోట మీకు సరిపోయే సైజు చెప్పండి; {brand}లో మీ సైజును మేము లెక్కిస్తాము.', savedSizes: 'మీరు సేవ్ చేసిన సైజులు', useMine: '{brand}లో నా {size} వాడండి',
    known: 'మీకు తెలిసిన బ్రాండ్', choose: 'బ్రాండ్ ఎంచుకోండి', kind: 'దుస్తుల రకం', wear: 'అక్కడ మీరు ధరించే సైజు', how: 'అది మీకు ఎలా సరిపోతుంది?',
    groupFitverse: 'FitVerseలో ఉన్న బ్రాండ్‌లు', groupPublished: 'బ్రాండ్‌ల సొంత సైజు చార్ట్‌లు', fromPublished: '{brand} ప్రచురించిన సైజు చార్ట్ ({title}) నుంచి, {date}న కాపీ చేసినది',
    'fit.good': 'బాగా సరిపోతుంది', 'fit.small': 'కొంచెం బిగుతు', 'fit.large': 'కొంచెం వదులు', findAt: 'ఏ బ్రాండ్‌లో సైజు కావాలి?', forA: 'దుస్తుల రకం', find: 'నా సైజు కనుగొనండి', save: 'నా సైజులలో సేవ్ చేయండి' },
  kn: { sureProduct: '{product}ನಲ್ಲಿ ಸೈಜ್ <b>{size}</b> ನಿಮಗೆ ಸರಿಹೊಂದುತ್ತದೆ.', sureBrand: '{brand}ನಲ್ಲಿ ಸೈಜ್ <b>{size}</b> ನಿಮಗೆ ಸರಿಹೊಂದುತ್ತದೆ.',
    between: 'ಸೈಜ್ <b>{size}</b>; ಎರಡು ಸೈಜ್‌ಗಳ ನಡುವೆ ಇದ್ದರೆ <b>{alt}</b>.', fromCharts: 'ಎರಡೂ ಬ್ರ್ಯಾಂಡ್‌ಗಳ ನಿಜವಾದ ಉಡುಪಿನ ಅಳತೆಗಳಿಂದ',
    shoppers: 'ಮತ್ತು ಎರಡನ್ನೂ ಧರಿಸುವ {n} ಗ್ರಾಹಕರಿಂದ', scanBetter: 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಇನ್ನೂ ನಿಖರ: ನೀವು ಧರಿಸುವ ಸೈಜ್‌ನಿಂದಲ್ಲ, ನಿಮ್ಮನ್ನೇ ಅಳೆಯುತ್ತದೆ.',
    standard: 'ಪ್ರಮಾಣಿತ ಸೈಜ್‌ಗಳು (XS–3XL)', standardShort: 'ಪ್ರಮಾಣಿತ', failed: 'ಅದು ಕೆಲಸ ಮಾಡಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', savedToast: 'ನನ್ನ ಸೈಜ್‌ಗಳಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ', notSaved: 'ಉಳಿಸಲಾಗಲಿಲ್ಲ.',
    title: 'ಬೇರೆ ಬ್ರ್ಯಾಂಡ್‌ನಲ್ಲಿ ನಿಮ್ಮ ಸೈಜ್ ಗೊತ್ತೇ?', lead: 'ಬೇರೆಡೆ ನಿಮಗೆ ಸರಿಹೊಂದುವ ಸೈಜ್ ಹೇಳಿ; ನಿಮ್ಮ ಸೈಜ್ ಅನ್ನು ನಾವು ಲೆಕ್ಕ ಹಾಕುತ್ತೇವೆ.',
    leadAt: 'ಬೇರೆಡೆ ನಿಮಗೆ ಸರಿಹೊಂದುವ ಸೈಜ್ ಹೇಳಿ; {brand}ನಲ್ಲಿ ನಿಮ್ಮ ಸೈಜ್ ಅನ್ನು ನಾವು ಲೆಕ್ಕ ಹಾಕುತ್ತೇವೆ.', savedSizes: 'ನೀವು ಉಳಿಸಿದ ಸೈಜ್‌ಗಳು', useMine: '{brand}ನಲ್ಲಿ ನನ್ನ {size} ಬಳಸಿ',
    known: 'ನಿಮಗೆ ಗೊತ್ತಿರುವ ಬ್ರ್ಯಾಂಡ್', choose: 'ಬ್ರ್ಯಾಂಡ್ ಆಯ್ಕೆಮಾಡಿ', kind: 'ಉಡುಪಿನ ಬಗೆ', wear: 'ಅಲ್ಲಿ ನೀವು ಧರಿಸುವ ಸೈಜ್', how: 'ಅದು ನಿಮಗೆ ಹೇಗೆ ಹೊಂದುತ್ತದೆ?',
    groupFitverse: 'FitVerseನಲ್ಲಿರುವ ಬ್ರ್ಯಾಂಡ್‌ಗಳು', groupPublished: 'ಬ್ರ್ಯಾಂಡ್‌ಗಳ ಸ್ವಂತ ಸೈಜ್ ಚಾರ್ಟ್‌ಗಳು', fromPublished: '{brand} ಪ್ರಕಟಿಸಿದ ಸೈಜ್ ಚಾರ್ಟ್‌ನಿಂದ ({title}), {date} ರಂದು ನಕಲು ಮಾಡಿದ್ದು',
    'fit.good': 'ಚೆನ್ನಾಗಿ ಹೊಂದುತ್ತದೆ', 'fit.small': 'ಸ್ವಲ್ಪ ಬಿಗಿ', 'fit.large': 'ಸ್ವಲ್ಪ ಸಡಿಲ', findAt: 'ಯಾವ ಬ್ರ್ಯಾಂಡ್‌ನಲ್ಲಿ ಸೈಜ್ ಬೇಕು?', forA: 'ಉಡುಪಿನ ಬಗೆ', find: 'ನನ್ನ ಸೈಜ್ ಹುಡುಕಿ', save: 'ನನ್ನ ಸೈಜ್‌ಗಳಲ್ಲಿ ಉಳಿಸಿ' },
  ml: { sureProduct: '{product}-ൽ സൈസ് <b>{size}</b> നിങ്ങൾക്ക് പാകമാകും.', sureBrand: '{brand}-ൽ സൈസ് <b>{size}</b> നിങ്ങൾക്ക് പാകമാകും.',
    between: 'സൈസ് <b>{size}</b>; രണ്ട് സൈസുകൾക്കിടയിലാണെങ്കിൽ <b>{alt}</b>.', fromCharts: 'രണ്ട് ബ്രാൻഡുകളുടെയും യഥാർത്ഥ വസ്ത്ര അളവുകളിൽ നിന്ന്',
    shoppers: 'കൂടാതെ രണ്ടും ധരിക്കുന്ന {n} ഷോപ്പർമാരിൽ നിന്ന്', scanBetter: 'ബോഡി സ്കാൻ കൂടുതൽ കൃത്യമാണ്: നിങ്ങൾ ധരിക്കുന്ന സൈസ് നോക്കിയല്ല, നിങ്ങളെത്തന്നെ അളക്കുന്നു.',
    standard: 'സ്റ്റാൻഡേർഡ് സൈസുകൾ (XS–3XL)', standardShort: 'സ്റ്റാൻഡേർഡ്', failed: 'അത് നടന്നില്ല. വീണ്ടും ശ്രമിക്കുക.', savedToast: 'എന്റെ സൈസുകളിൽ സേവ് ചെയ്തു', notSaved: 'സേവ് ചെയ്യാനായില്ല.',
    title: 'മറ്റൊരു ബ്രാൻഡിലെ നിങ്ങളുടെ സൈസ് അറിയാമോ?', lead: 'മറ്റെവിടെയെങ്കിലും നിങ്ങൾക്ക് പാകമാകുന്ന സൈസ് പറയൂ; നിങ്ങളുടെ സൈസ് ഞങ്ങൾ കണക്കാക്കാം.',
    leadAt: 'മറ്റെവിടെയെങ്കിലും നിങ്ങൾക്ക് പാകമാകുന്ന സൈസ് പറയൂ; {brand}-ലെ നിങ്ങളുടെ സൈസ് ഞങ്ങൾ കണക്കാക്കാം.', savedSizes: 'നിങ്ങൾ സേവ് ചെയ്ത സൈസുകൾ', useMine: '{brand}-ൽ എന്റെ {size} ഉപയോഗിക്കുക',
    known: 'നിങ്ങൾക്കറിയാവുന്ന ബ്രാൻഡ്', choose: 'ബ്രാൻഡ് തിരഞ്ഞെടുക്കുക', kind: 'വസ്ത്രത്തിന്റെ തരം', wear: 'അവിടെ നിങ്ങൾ ധരിക്കുന്ന സൈസ്', how: 'അത് നിങ്ങൾക്ക് എങ്ങനെ പാകമാകുന്നു?',
    groupFitverse: 'FitVerse-ലെ ബ്രാൻഡുകൾ', groupPublished: 'ബ്രാൻഡുകളുടെ സ്വന്തം സൈസ് ചാർട്ടുകൾ', fromPublished: '{brand} പ്രസിദ്ധീകരിച്ച സൈസ് ചാർട്ടിൽനിന്ന് ({title}), {date}-ന് പകർത്തിയത്',
    'fit.good': 'നന്നായി പാകമാകുന്നു', 'fit.small': 'അല്പം ഇറുക്കം', 'fit.large': 'അല്പം അയവ്', findAt: 'ഏത് ബ്രാൻഡിലെ സൈസ് വേണം?', forA: 'വസ്ത്രത്തിന്റെ തരം', find: 'എന്റെ സൈസ് കണ്ടെത്തുക', save: 'എന്റെ സൈസുകളിൽ സേവ് ചെയ്യുക' },
})

type Option = { slug: string; name: string; published: boolean }

/** FitVerse brands (and standard sizes) first, then brands' own published charts, each under a heading. */
function BrandOptions({ options, groups }: { options: Option[]; groups: [string, string] }) {
  const ours = options.filter((o) => !o.published)
  const published = options.filter((o) => o.published)
  if (!published.length) return <>{ours.map((o) => <option key={o.slug} value={o.slug}>{o.name}</option>)}</>
  return (
    <>
      <optgroup label={groups[0]}>{ours.map((o) => <option key={o.slug} value={o.slug}>{o.name}</option>)}</optgroup>
      <optgroup label={groups[1]}>{published.map((o) => <option key={o.slug} value={o.slug}>{o.name}</option>)}</optgroup>
    </>
  )
}

type Target = { brand: string; brandName: string; sku?: string; category?: string }

const FITS: WornFit[] = ['good', 'small', 'large']

/** A hang tag: the brand and the size, with a punched hole, swinging in on its string. */
function Tag({ brand, size, tone, delay = 0, testid }: { brand: string; size: string; tone: 'ivory' | 'kumkum'; delay?: number; testid?: string }) {
  const reduce = useReducedMotion()
  return (
    <motion.div
      initial={reduce ? false : { rotateY: -70, rotateZ: -8, opacity: 0, y: -12 }}
      animate={{ rotateY: 0, rotateZ: tone === 'kumkum' ? 3 : -3, opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 160, damping: 14, delay }}
      style={{ transformPerspective: 700, transformOrigin: '50% 0%' }}
      className={cn('relative w-[6rem] shrink-0 rounded-[20px] px-2.5 pb-3.5 pt-7 text-center shadow-[0_18px_30px_-14px_rgb(22_18_15/.45)] sm:w-[8.5rem] sm:rounded-[22px] sm:px-4 sm:pb-4 sm:pt-8',
        tone === 'kumkum' ? 'bg-kumkum text-ivory' : 'bg-ivory text-ink ring-1 ring-ink/10')}>
      <span aria-hidden className={cn('absolute left-1/2 top-3 size-3 -translate-x-1/2 rounded-full', tone === 'kumkum' ? 'bg-kumkum-deep' : 'bg-sand')} />
      <p className={cn('line-clamp-2 break-words text-[10px] font-bold uppercase leading-tight tracking-[0.1em] sm:text-xs', tone === 'kumkum' ? 'text-ivory/75' : 'text-muted')}>{brand}</p>
      <p className="mt-1 font-display text-4xl leading-none sm:text-5xl" data-testid={testid}>{size}</p>
    </motion.div>
  )
}

function Answer({ tr, from, fromBrand }: { tr: Translation; from: string; fromBrand: string }) {
  const t = useT(W)
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-6 overflow-hidden rounded-[28px] bg-ink p-5 text-ivory sm:p-6" data-testid="translation" aria-live="polite">
      <div className="flex items-center justify-center gap-2 sm:gap-5">
        <Tag brand={fromBrand} size={from} tone="ivory" />
        <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.25, type: 'spring' }} className="grid size-10 shrink-0 place-items-center rounded-full bg-marigold text-ink sm:size-11">
          <ArrowRight className="size-5" aria-hidden />
        </motion.span>
        <Tag brand={tr.brand} size={tr.size} tone="kumkum" delay={0.15} testid="translated-size" />
      </div>
      <p className="mt-6 text-center text-lg font-semibold">
        {tr.sure ? t.rich(tr.product ? 'sureProduct' : 'sureBrand', { b: (x) => <b>{x}</b> }, { size: tr.size, product: tr.product ?? '', brand: tr.brand })
          : t.rich('between', { b: (x) => <b>{x}</b> }, { size: tr.size, alt: tr.alternative ?? '' })}
      </p>
      <p className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-ivory/70">
        <span className="inline-flex items-center gap-1.5"><Sparkles className="size-4 text-marigold" aria-hidden />
          {tr.basis === 'published' && tr.source
            ? <a href={tr.source} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-ivory" data-testid="translation-source">
              {t('fromPublished', { brand: tr.brand, title: tr.chartTitle ?? '', date: new Date(tr.copiedOn ?? '').toLocaleDateString(locale(t.lang), { day: 'numeric', month: 'short', year: 'numeric' }) })}</a>
            : t('fromCharts')}</span>
        {tr.shoppers != null && <span className="inline-flex items-center gap-1.5" data-testid="translation-shoppers"><Users className="size-4 text-marigold" aria-hidden /> {t('shoppers', { n: tr.shoppers })}</span>}
      </p>
      <p className="mt-3 text-center text-xs text-ivory/50">{t('scanBetter')}</p>
    </motion.div>
  )
}

/**
 * The Size Translator: "I wear M in Brand A" → a size here. With a target it sizes that product
 * (or brand); without one the shopper picks the brand to size for.
 */
export function SizeTranslator({ target, src = 'link', signedIn = false, onSize, className }: {
  target?: Target; src?: 'link' | 'widget'; signedIn?: boolean; onSize?: (size: string) => void; className?: string
}) {
  const toast = useToast()
  const t = useT(W)
  const c = useCommon()
  const qc = useQueryClient()
  const brands = useQuery({ queryKey: ['translator-brands'], queryFn: translator.brands, staleTime: 5 * 60_000 })
  const mine = useQuery({ queryKey: ['my-sizes'], queryFn: translator.mine, enabled: signedIn, retry: false })
  const [fromBrand, setFromBrand] = useState('')
  const [category, setCategory] = useState('')
  const [size, setSize] = useState('')
  const [fit, setFit] = useState<WornFit>('good')
  const [toBrand, setToBrand] = useState(target?.brand ?? '')
  const [toCategory, setToCategory] = useState(target?.category ?? '')
  const [answer, setAnswer] = useState<{ tr: Translation; from: string; fromBrand: string } | null>(null)

  const options = useMemo(() => {
    const list = (brands.data?.brands ?? []).map((b) => ({ slug: b.slug, name: b.name, categories: b.categories, published: !!b.published }))
    return [...list, { slug: 'standard', name: t('standard'), categories: brands.data?.standard.categories ?? [], published: false }]
  }, [brands.data, t])
  const from = options.find((o) => o.slug === fromBrand)
  const cats: SizeCategory[] = from?.categories ?? []
  const cat = cats.find((c) => c.category === category)
  const to = options.find((o) => o.slug === toBrand)

  const prefill = useRef<WornSize | null>(null)
  function pickSaved(w: WornSize) {
    prefill.current = w
    if (w.brand === fromBrand) { setCategory(w.category); setSize(w.size); setFit(w.fit); prefill.current = null } else setFromBrand(w.brand)
  }
  useEffect(() => {
    const p = prefill.current
    if (p && p.brand === fromBrand) { setCategory(p.category); setSize(p.size); setFit(p.fit); prefill.current = null; return }
    if (from && !cats.some((c) => c.category === category)) { setCategory(cats[0]?.category ?? ''); setSize('') }
  }, [fromBrand]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!target && to && !to.categories.some((c) => c.category === toCategory)) setToCategory(to.categories[0]?.category ?? '') }, [toBrand]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = useMutation({
    mutationFn: () => translator.translate({ brand: fromBrand, category, size, fit },
      target?.sku ? { brand: target.brand, sku: target.sku } : { brand: toBrand, category: target?.category ?? toCategory }, src),
    onSuccess: (tr) => { setAnswer({ tr, from: size, fromBrand: from?.slug === 'standard' ? t('standardShort') : from?.name ?? '' }); onSize?.(tr.size) },
    onError: (e) => toast(e instanceof ApiError ? e.message : t('failed')),
  })
  const save = useMutation({
    mutationFn: () => translator.save({ brand: fromBrand, category, size, fit }),
    onSuccess: (r) => { qc.setQueryData(['my-sizes'], r); toast(t('savedToast')) },
    onError: (e) => toast(e instanceof ApiError ? e.message : t('notSaved')),
  })
  const ready = fromBrand && category && size && (target || (toBrand && toCategory))
  const saved = mine.data?.sizes ?? []

  return (
    <div className={cn('rounded-[28px] bg-ivory p-6 sm:p-7', className)} data-testid="size-translator">
      <h3 className="flex items-center gap-2.5 text-2xl"><Languages className="size-6 text-peacock" aria-hidden /> {t('title')}</h3>
      <p className="mt-1 text-muted">{target ? t('leadAt', { brand: target.brandName }) : t('lead')}</p>

      {saved.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2" aria-label={t('savedSizes')}>
          {saved.slice(0, 4).map((w) => (
            <button key={w.id} type="button" onClick={() => pickSaved(w)}
              className="rounded-full bg-peacock/10 px-4 py-2 text-sm font-bold text-peacock transition-transform hover:-translate-y-0.5 active:scale-95">
              {t('useMine', { size: w.size, brand: w.brand === 'standard' ? t('standardShort') : w.brandName })}
            </button>
          ))}
        </div>
      )}

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1.5 text-sm font-bold">{t('known')}
          <select value={fromBrand} onChange={(e) => setFromBrand(e.target.value)} disabled={brands.isLoading}
            className="min-h-12 w-full min-w-0 truncate rounded-2xl border border-ink/15 bg-white px-4 text-base font-medium">
            <option value="">{t('choose')}</option>
            <BrandOptions options={options} groups={[t('groupFitverse'), t('groupPublished')]} />
          </select>
        </label>
        <label className="grid min-w-0 gap-1.5 text-sm font-bold">{t('kind')}
          <select value={category} onChange={(e) => { setCategory(e.target.value); setSize('') }} disabled={!from}
            className="min-h-12 w-full min-w-0 truncate rounded-2xl border border-ink/15 bg-white px-4 text-base font-medium disabled:opacity-50">
            {cats.map((k) => <option key={k.category} value={k.category}>{categoryName(c, k.category, k.label)}</option>)}
          </select>
        </label>
      </div>

      {cat && (
        <fieldset className="mt-5">
          <legend className="text-sm font-bold">{t('wear')}</legend>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={t('wear')}>
            {cat.sizes.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={size === s} onClick={() => setSize(s)}
                className={cn('min-h-12 min-w-14 rounded-2xl px-4 font-bold transition-all active:scale-95',
                  size === s ? 'bg-ink text-ivory shadow-[0_4px_0_var(--color-kumkum)] -translate-y-0.5' : 'bg-white ring-1 ring-ink/12 hover:-translate-y-0.5')}>
                {s}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {size && (
        <fieldset className="mt-5">
          <legend className="text-sm font-bold">{t('how')}</legend>
          <div className="mt-2 inline-flex flex-wrap rounded-2xl bg-white p-1 ring-1 ring-ink/10" role="radiogroup" aria-label={t('how')}>
            {FITS.map((f) => (
              <button key={f} type="button" role="radio" aria-checked={fit === f} onClick={() => setFit(f)}
                className={cn('relative min-h-11 rounded-xl px-4 text-sm font-bold transition-colors', fit === f ? 'text-ivory' : 'text-ink/70 hover:text-ink')}>
                {fit === f && <motion.span layoutId={`fit-pill-${target?.sku ?? 'any'}`} className="absolute inset-0 rounded-xl bg-peacock" transition={{ type: 'spring', stiffness: 380, damping: 30 }} />}
                <span className="relative">{t(`fit.${f}`)}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {!target && (
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5 text-sm font-bold">{t('findAt')}
            <select value={toBrand} onChange={(e) => setToBrand(e.target.value)}
              className="min-h-12 w-full min-w-0 truncate rounded-2xl border border-ink/15 bg-white px-4 text-base font-medium">
              <option value="">{t('choose')}</option>
              <BrandOptions options={options.filter((o) => o.slug !== 'standard')} groups={[t('groupFitverse'), t('groupPublished')]} />
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-bold">{t('forA')}
            <select value={toCategory} onChange={(e) => setToCategory(e.target.value)} disabled={!to}
              className="min-h-12 w-full min-w-0 truncate rounded-2xl border border-ink/15 bg-white px-4 text-base font-medium disabled:opacity-50">
              {(to?.categories ?? []).map((k) => <option key={k.category} value={k.category}>{categoryName(c, k.category, k.label)}</option>)}
            </select>
          </label>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <DepthButton className="sm:w-64" disabled={!ready} busy={go.isPending} onClick={() => go.mutate()}>{t('find')}</DepthButton>
        {signedIn && size && fromBrand && (
          <button type="button" onClick={() => save.mutate()} disabled={save.isPending}
            className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 border-peacock/30 px-5 font-bold text-peacock transition-transform hover:-translate-y-0.5 active:scale-95">
            <BookmarkPlus className="size-5" aria-hidden /> {t('save')}
          </button>
        )}
      </div>

      <AnimatePresence mode="wait">
        {answer && <Answer key={`${answer.tr.size}-${answer.from}-${answer.fromBrand}`} {...answer} />}
      </AnimatePresence>
    </div>
  )
}
