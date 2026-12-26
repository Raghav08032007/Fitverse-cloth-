/**
 * Phase 18 · Wording review.
 *
 * WordingLoader brings in wording that FitVerse staff approved, so it replaces the built-in text
 * for everyone without a new release. ReviewMode is for reviewers (people staff gave one or more
 * review languages): a dock to switch review on, then tap any text to suggest better wording, or
 * pick it from "Text on this page" (which also covers text that can't be tapped, such as hints
 * inside boxes). Suggestions go to staff for approval in the admin console.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Check, ChevronUp, Eye, Hand, Languages, List, MessageSquareText, MousePointer2, PenLine, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { ApiError, wording, type WordingSuggestion } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'
import { LANGS, setServerLines, shownLine, toolsWords, unmark, useLang, useLangStore, useT, useWording, wordingProblems, type Lang, type Line } from '../lib/i18n'
import { lineAt, linesOnScreen } from '../lib/reviewTap'
import { DepthButton } from './buttons/DepthButton'
import { useToast } from './Toast'

const W = toolsWords({
  en: {
    dock: 'Wording review', on: 'Review is on', off: 'Review is off', tap: 'Tap text', use: 'Use the app', preview: 'Show my suggestions',
    onPage: 'Text on this page', mine: 'My suggestions', notYours: 'You review {langs}. Switch to one of them to suggest wording.',
    tapHint: 'Tap any text to suggest better wording.', title: 'Suggest better wording', english: 'In English', now: 'Now', yours: 'Your wording',
    note: 'Why? (optional)', send: 'Send for approval', cancel: 'Cancel', sent: 'Sent. FitVerse will check it.',
    blanksHelp: 'Words in {curly brackets} are filled in by the app. Keep them exactly as they are.', marksHelp: 'Some words are marked to show in bold. Keep the marks round the same words.',
    'p.empty': 'Write your wording.', 'p.long': 'This is too long.', 'p.blanks': 'Keep every blank in curly brackets as in the English.',
    'p.marks': 'Keep the bold marks as in the English.', 'p.same': "That's the same as the wording now.",
    'st.pending': 'Waiting for approval', 'st.approved': 'Approved', 'st.rejected': 'Not used', 'st.withdrawn': 'Withdrawn',
    withdraw: 'Withdraw', search: 'Search', none: 'Nothing here yet.', said: 'FitVerse said: {reason}', close: 'Close',
    hidden: "Some text can't be tapped, such as hints inside boxes. Find it here.", lines: '{n} lines', failed: "That didn't work. Try again.",
    open: 'Open', notLang: 'This text is in {lang}. You review {langs}.',
    server: 'Messages & emails', serverTitle: 'Messages, emails and fit sentences', serverIntro: "These come from FitVerse's server. Some appear only now and then, such as error messages and emails, so find them here.", 'g.msg': 'Messages', 'g.fit': 'Fit sentences', 'g.zone': 'Words in fit sentences', 'g.name': 'Measurement names', 'g.scan': 'Body Scan notes', 'g.email': 'Emails', about: 'About this line',
  },
  ta: {
    dock: 'சொல் மதிப்பாய்வு', on: 'மதிப்பாய்வு இயக்கத்தில்', off: 'மதிப்பாய்வு நிறுத்தத்தில்', tap: 'எழுத்தைத் தொடு', use: 'ஆப்பைப் பயன்படுத்து', preview: 'என் பரிந்துரைகளைக் காட்டு',
    onPage: 'இந்தப் பக்கத்தில் உள்ள எழுத்து', mine: 'என் பரிந்துரைகள்', notYours: 'நீங்கள் மதிப்பாய்வு செய்வது {langs}. சொற்களைப் பரிந்துரைக்க அவற்றில் ஒன்றுக்கு மாறுங்கள்.',
    tapHint: 'சிறந்த சொற்களைப் பரிந்துரைக்க எந்த எழுத்தையும் தொடுங்கள்.', title: 'சிறந்த சொற்களைப் பரிந்துரையுங்கள்', english: 'ஆங்கிலத்தில்', now: 'இப்போது', yours: 'உங்கள் சொற்கள்',
    note: 'ஏன்? (விருப்பம்)', send: 'ஒப்புதலுக்கு அனுப்பு', cancel: 'ரத்துசெய்', sent: 'அனுப்பப்பட்டது. FitVerse சரிபார்க்கும்.',
    blanksHelp: '{அடைப்புக்குறிக்குள்} உள்ள சொற்களை ஆப் நிரப்பும். அவற்றை அப்படியே வைத்திருங்கள்.', marksHelp: 'சில சொற்கள் தடித்த எழுத்தில் வரக் குறிக்கப்பட்டுள்ளன. அதே சொற்களைச் சுற்றி அந்தக் குறிகளை வையுங்கள்.',
    'p.empty': 'உங்கள் சொற்களை எழுதுங்கள்.', 'p.long': 'இது மிக நீளமானது.', 'p.blanks': 'அடைப்புக்குறிக்குள் உள்ள ஒவ்வொரு இடத்தையும் ஆங்கிலத்தில் உள்ளபடியே வையுங்கள்.',
    'p.marks': 'தடித்த எழுத்துக் குறிகளை ஆங்கிலத்தில் உள்ளபடியே வையுங்கள்.', 'p.same': 'இது இப்போதுள்ள சொற்களைப் போலவே உள்ளது.',
    'st.pending': 'ஒப்புதலுக்குக் காத்திருக்கிறது', 'st.approved': 'ஒப்புதல் பெற்றது', 'st.rejected': 'பயன்படுத்தப்படவில்லை', 'st.withdrawn': 'திரும்பப் பெறப்பட்டது',
    withdraw: 'திரும்பப் பெறு', search: 'தேடு', none: 'இங்கு இன்னும் எதுவும் இல்லை.', said: 'FitVerse சொன்னது: {reason}', close: 'மூடு',
    hidden: 'பெட்டிகளுக்குள் உள்ள குறிப்புகள் போன்ற சில எழுத்துகளைத் தொட முடியாது. அவற்றை இங்கே காணலாம்.', lines: '{n} வரிகள்', failed: 'அது வேலை செய்யவில்லை. மீண்டும் முயலவும்.',
    open: 'திற', notLang: 'இந்த எழுத்து {lang}-இல் உள்ளது. நீங்கள் மதிப்பாய்வு செய்வது {langs}.',
    server: 'செய்திகள், மின்னஞ்சல்கள்', serverTitle: 'செய்திகள், மின்னஞ்சல்கள், பொருத்த வாக்கியங்கள்', serverIntro: 'இவை FitVerse சர்வரிலிருந்து வருகின்றன. பிழைச் செய்திகள், மின்னஞ்சல்கள் போன்ற சில எப்போதாவதுதான் தோன்றும்; அவற்றை இங்கே காணலாம்.', 'g.msg': 'செய்திகள்', 'g.fit': 'பொருத்த வாக்கியங்கள்', 'g.zone': 'பொருத்த வாக்கியங்களில் உள்ள சொற்கள்', 'g.name': 'அளவுகளின் பெயர்கள்', 'g.scan': 'பாடி ஸ்கேன் குறிப்புகள்', 'g.email': 'மின்னஞ்சல்கள்', about: 'இந்த வரி பற்றி',
  },
  hi: {
    dock: 'शब्द समीक्षा', on: 'समीक्षा चालू है', off: 'समीक्षा बंद है', tap: 'टेक्स्ट पर टैप करें', use: 'ऐप इस्तेमाल करें', preview: 'मेरे सुझाव दिखाएँ',
    onPage: 'इस पेज का टेक्स्ट', mine: 'मेरे सुझाव', notYours: 'आप {langs} की समीक्षा करते हैं। शब्द सुझाने के लिए इनमें से किसी एक पर जाएँ।',
    tapHint: 'बेहतर शब्द सुझाने के लिए किसी भी टेक्स्ट पर टैप करें।', title: 'बेहतर शब्द सुझाएँ', english: 'अंग्रेज़ी में', now: 'अभी', yours: 'आपके शब्द',
    note: 'क्यों? (वैकल्पिक)', send: 'मंज़ूरी के लिए भेजें', cancel: 'रद्द करें', sent: 'भेज दिया। FitVerse इसे जाँचेगा।',
    blanksHelp: '{कोष्ठक} वाले शब्द ऐप भरता है। उन्हें बिल्कुल वैसे ही रखें।', marksHelp: 'कुछ शब्द मोटे अक्षरों के लिए चिह्नित हैं। इन निशानों को उन्हीं शब्दों के आसपास रखें।',
    'p.empty': 'अपने शब्द लिखें।', 'p.long': 'यह बहुत लंबा है।', 'p.blanks': 'कोष्ठक वाली हर खाली जगह अंग्रेज़ी की तरह ही रखें।',
    'p.marks': 'मोटे अक्षरों वाले निशान अंग्रेज़ी की तरह ही रखें।', 'p.same': 'यह अभी के शब्दों जैसा ही है।',
    'st.pending': 'मंज़ूरी का इंतज़ार', 'st.approved': 'मंज़ूर', 'st.rejected': 'इस्तेमाल नहीं हुआ', 'st.withdrawn': 'वापस लिया',
    withdraw: 'वापस लें', search: 'खोजें', none: 'यहाँ अभी कुछ नहीं है।', said: 'FitVerse ने कहा: {reason}', close: 'बंद करें',
    hidden: 'कुछ टेक्स्ट पर टैप नहीं हो सकता, जैसे बॉक्स के अंदर के संकेत। उन्हें यहाँ ढूँढें।', lines: '{n} पंक्तियाँ', failed: 'यह नहीं हुआ। फिर कोशिश करें।',
    open: 'खोलें', notLang: 'यह टेक्स्ट {lang} में है। आप {langs} की समीक्षा करते हैं।',
    server: 'संदेश और ईमेल', serverTitle: 'संदेश, ईमेल और फ़िट वाक्य', serverIntro: 'ये FitVerse के सर्वर से आते हैं। गलती के संदेश और ईमेल जैसे कुछ कभी-कभार ही दिखते हैं, इसलिए उन्हें यहाँ ढूँढें।', 'g.msg': 'संदेश', 'g.fit': 'फ़िट वाक्य', 'g.zone': 'फ़िट वाक्यों के शब्द', 'g.name': 'नापों के नाम', 'g.scan': 'बॉडी स्कैन नोट', 'g.email': 'ईमेल', about: 'इस पंक्ति के बारे में',
  },
  te: {
    dock: 'పదాల సమీక్ష', on: 'సమీక్ష ఆన్‌లో ఉంది', off: 'సమీక్ష ఆఫ్‌లో ఉంది', tap: 'అక్షరాలను తాకండి', use: 'యాప్ వాడండి', preview: 'నా సూచనలు చూపించు',
    onPage: 'ఈ పేజీలోని అక్షరాలు', mine: 'నా సూచనలు', notYours: 'మీరు {langs} సమీక్షిస్తారు. పదాలు సూచించడానికి వాటిలో ఒకదానికి మారండి.',
    tapHint: 'మెరుగైన పదాలు సూచించడానికి ఏ అక్షరాలనైనా తాకండి.', title: 'మెరుగైన పదాలు సూచించండి', english: 'ఇంగ్లీష్‌లో', now: 'ఇప్పుడు', yours: 'మీ పదాలు',
    note: 'ఎందుకు? (ఐచ్ఛికం)', send: 'ఆమోదానికి పంపండి', cancel: 'రద్దు చేయండి', sent: 'పంపాము. FitVerse దీన్ని చూస్తుంది.',
    blanksHelp: '{బ్రాకెట్లలోని} పదాలను యాప్ నింపుతుంది. వాటిని అలాగే ఉంచండి.', marksHelp: 'కొన్ని పదాలు బోల్డ్‌గా కనిపించేలా గుర్తించబడ్డాయి. ఆ గుర్తులను అవే పదాల చుట్టూ ఉంచండి.',
    'p.empty': 'మీ పదాలు రాయండి.', 'p.long': 'ఇది చాలా పొడవుగా ఉంది.', 'p.blanks': 'బ్రాకెట్లలోని ప్రతి ఖాళీని ఇంగ్లీష్‌లో ఉన్నట్టే ఉంచండి.',
    'p.marks': 'బోల్డ్ గుర్తులను ఇంగ్లీష్‌లో ఉన్నట్టే ఉంచండి.', 'p.same': 'ఇది ఇప్పుడున్న పదాలలాగే ఉంది.',
    'st.pending': 'ఆమోదం కోసం వేచి ఉంది', 'st.approved': 'ఆమోదించారు', 'st.rejected': 'వాడలేదు', 'st.withdrawn': 'వెనక్కి తీసుకున్నారు',
    withdraw: 'వెనక్కి తీసుకోండి', search: 'వెతకండి', none: 'ఇక్కడ ఇంకా ఏమీ లేదు.', said: 'FitVerse చెప్పింది: {reason}', close: 'మూసివేయండి',
    hidden: 'పెట్టెల్లోని సూచనల లాంటి కొన్ని అక్షరాలను తాకలేరు. వాటిని ఇక్కడ చూడండి.', lines: '{n} వాక్యాలు', failed: 'అది పని చేయలేదు. మళ్ళీ ప్రయత్నించండి.',
    open: 'తెరవండి', notLang: 'ఈ అక్షరాలు {lang}లో ఉన్నాయి. మీరు {langs} సమీక్షిస్తారు.',
    server: 'సందేశాలు, ఈమెయిల్స్', serverTitle: 'సందేశాలు, ఈమెయిల్స్, ఫిట్ వాక్యాలు', serverIntro: 'ఇవి FitVerse సర్వర్ నుండి వస్తాయి. ఎర్రర్ సందేశాలు, ఈమెయిల్స్ లాంటి కొన్ని అప్పుడప్పుడే కనిపిస్తాయి, కాబట్టి వాటిని ఇక్కడ చూడండి.', 'g.msg': 'సందేశాలు', 'g.fit': 'ఫిట్ వాక్యాలు', 'g.zone': 'ఫిట్ వాక్యాల్లోని పదాలు', 'g.name': 'కొలతల పేర్లు', 'g.scan': 'బాడీ స్కాన్ నోట్స్', 'g.email': 'ఈమెయిల్స్', about: 'ఈ వాక్యం గురించి',
  },
  kn: {
    dock: 'ಪದಗಳ ವಿಮರ್ಶೆ', on: 'ವಿಮರ್ಶೆ ಆನ್ ಆಗಿದೆ', off: 'ವಿಮರ್ಶೆ ಆಫ್ ಆಗಿದೆ', tap: 'ಅಕ್ಷರಗಳನ್ನು ಸ್ಪರ್ಶಿಸಿ', use: 'ಆ್ಯಪ್ ಬಳಸಿ', preview: 'ನನ್ನ ಸಲಹೆಗಳನ್ನು ತೋರಿಸಿ',
    onPage: 'ಈ ಪುಟದ ಅಕ್ಷರಗಳು', mine: 'ನನ್ನ ಸಲಹೆಗಳು', notYours: 'ನೀವು {langs} ವಿಮರ್ಶಿಸುತ್ತೀರಿ. ಪದಗಳನ್ನು ಸೂಚಿಸಲು ಅವುಗಳಲ್ಲಿ ಒಂದಕ್ಕೆ ಬದಲಿಸಿ.',
    tapHint: 'ಉತ್ತಮ ಪದಗಳನ್ನು ಸೂಚಿಸಲು ಯಾವುದೇ ಅಕ್ಷರಗಳನ್ನು ಸ್ಪರ್ಶಿಸಿ.', title: 'ಉತ್ತಮ ಪದಗಳನ್ನು ಸೂಚಿಸಿ', english: 'ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ', now: 'ಈಗ', yours: 'ನಿಮ್ಮ ಪದಗಳು',
    note: 'ಏಕೆ? (ಐಚ್ಛಿಕ)', send: 'ಅನುಮೋದನೆಗೆ ಕಳುಹಿಸಿ', cancel: 'ರದ್ದುಮಾಡಿ', sent: 'ಕಳುಹಿಸಲಾಗಿದೆ. FitVerse ಇದನ್ನು ಪರಿಶೀಲಿಸುತ್ತದೆ.',
    blanksHelp: '{ಆವರಣದೊಳಗಿನ} ಪದಗಳನ್ನು ಆ್ಯಪ್ ತುಂಬುತ್ತದೆ. ಅವುಗಳನ್ನು ಹಾಗೆಯೇ ಇಡಿ.', marksHelp: 'ಕೆಲವು ಪದಗಳು ದಪ್ಪ ಅಕ್ಷರಗಳಲ್ಲಿ ಕಾಣುವಂತೆ ಗುರುತಿಸಲಾಗಿದೆ. ಆ ಗುರುತುಗಳನ್ನು ಅದೇ ಪದಗಳ ಸುತ್ತ ಇಡಿ.',
    'p.empty': 'ನಿಮ್ಮ ಪದಗಳನ್ನು ಬರೆಯಿರಿ.', 'p.long': 'ಇದು ತುಂಬಾ ಉದ್ದವಾಗಿದೆ.', 'p.blanks': 'ಆವರಣದೊಳಗಿನ ಪ್ರತಿ ಖಾಲಿ ಜಾಗವನ್ನು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿರುವಂತೆಯೇ ಇಡಿ.',
    'p.marks': 'ದಪ್ಪ ಅಕ್ಷರದ ಗುರುತುಗಳನ್ನು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿರುವಂತೆಯೇ ಇಡಿ.', 'p.same': 'ಇದು ಈಗಿರುವ ಪದಗಳಂತೆಯೇ ಇದೆ.',
    'st.pending': 'ಅನುಮೋದನೆಗೆ ಕಾಯುತ್ತಿದೆ', 'st.approved': 'ಅನುಮೋದಿಸಲಾಗಿದೆ', 'st.rejected': 'ಬಳಸಿಲ್ಲ', 'st.withdrawn': 'ಹಿಂಪಡೆಯಲಾಗಿದೆ',
    withdraw: 'ಹಿಂಪಡೆಯಿರಿ', search: 'ಹುಡುಕಿ', none: 'ಇಲ್ಲಿ ಇನ್ನೂ ಏನೂ ಇಲ್ಲ.', said: 'FitVerse ಹೇಳಿದ್ದು: {reason}', close: 'ಮುಚ್ಚಿ',
    hidden: 'ಪೆಟ್ಟಿಗೆಗಳೊಳಗಿನ ಸೂಚನೆಗಳಂತಹ ಕೆಲವು ಅಕ್ಷರಗಳನ್ನು ಸ್ಪರ್ಶಿಸಲಾಗದು. ಅವುಗಳನ್ನು ಇಲ್ಲಿ ಹುಡುಕಿ.', lines: '{n} ಸಾಲುಗಳು', failed: 'ಅದು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    open: 'ತೆರೆಯಿರಿ', notLang: 'ಈ ಅಕ್ಷರಗಳು {lang}ನಲ್ಲಿವೆ. ನೀವು {langs} ವಿಮರ್ಶಿಸುತ್ತೀರಿ.',
    server: 'ಸಂದೇಶಗಳು, ಇಮೇಲ್‌ಗಳು', serverTitle: 'ಸಂದೇಶಗಳು, ಇಮೇಲ್‌ಗಳು, ಫಿಟ್ ವಾಕ್ಯಗಳು', serverIntro: 'ಇವು FitVerse ಸರ್ವರ್‌ನಿಂದ ಬರುತ್ತವೆ. ದೋಷ ಸಂದೇಶಗಳು, ಇಮೇಲ್‌ಗಳಂತಹ ಕೆಲವು ಆಗಾಗ ಮಾತ್ರ ಕಾಣಿಸುತ್ತವೆ, ಆದ್ದರಿಂದ ಅವುಗಳನ್ನು ಇಲ್ಲಿ ಹುಡುಕಿ.', 'g.msg': 'ಸಂದೇಶಗಳು', 'g.fit': 'ಫಿಟ್ ವಾಕ್ಯಗಳು', 'g.zone': 'ಫಿಟ್ ವಾಕ್ಯಗಳಲ್ಲಿನ ಪದಗಳು', 'g.name': 'ಅಳತೆಗಳ ಹೆಸರುಗಳು', 'g.scan': 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಟಿಪ್ಪಣಿಗಳು', 'g.email': 'ಇಮೇಲ್‌ಗಳು', about: 'ಈ ಸಾಲಿನ ಬಗ್ಗೆ',
  },
  ml: {
    dock: 'വാക്കുകളുടെ റിവ്യൂ', on: 'റിവ്യൂ ഓണാണ്', off: 'റിവ്യൂ ഓഫാണ്', tap: 'എഴുത്തിൽ തൊടുക', use: 'ആപ്പ് ഉപയോഗിക്കുക', preview: 'എന്റെ നിർദ്ദേശങ്ങൾ കാണിക്കുക',
    onPage: 'ഈ പേജിലെ എഴുത്ത്', mine: 'എന്റെ നിർദ്ദേശങ്ങൾ', notYours: 'നിങ്ങൾ റിവ്യൂ ചെയ്യുന്നത് {langs}. വാക്കുകൾ നിർദ്ദേശിക്കാൻ അവയിലൊന്നിലേക്ക് മാറുക.',
    tapHint: 'മികച്ച വാക്കുകൾ നിർദ്ദേശിക്കാൻ ഏത് എഴുത്തിലും തൊടുക.', title: 'മികച്ച വാക്കുകൾ നിർദ്ദേശിക്കുക', english: 'ഇംഗ്ലീഷിൽ', now: 'ഇപ്പോൾ', yours: 'നിങ്ങളുടെ വാക്കുകൾ',
    note: 'എന്തുകൊണ്ട്? (ഐച്ഛികം)', send: 'അംഗീകാരത്തിന് അയയ്ക്കുക', cancel: 'റദ്ദാക്കുക', sent: 'അയച്ചു. FitVerse ഇത് പരിശോധിക്കും.',
    blanksHelp: '{ബ്രാക്കറ്റിലുള്ള} വാക്കുകൾ ആപ്പ് പൂരിപ്പിക്കും. അവ അതേപടി വയ്ക്കുക.', marksHelp: 'ചില വാക്കുകൾ കട്ടിയുള്ള അക്ഷരത്തിൽ കാണാൻ അടയാളപ്പെടുത്തിയിരിക്കുന്നു. ആ അടയാളങ്ങൾ അതേ വാക്കുകൾക്ക് ചുറ്റും വയ്ക്കുക.',
    'p.empty': 'നിങ്ങളുടെ വാക്കുകൾ എഴുതുക.', 'p.long': 'ഇത് വളരെ നീളമുള്ളതാണ്.', 'p.blanks': 'ബ്രാക്കറ്റിലുള്ള ഓരോ ഒഴിവും ഇംഗ്ലീഷിലുള്ളതുപോലെ തന്നെ വയ്ക്കുക.',
    'p.marks': 'കട്ടിയുള്ള അക്ഷരത്തിന്റെ അടയാളങ്ങൾ ഇംഗ്ലീഷിലുള്ളതുപോലെ തന്നെ വയ്ക്കുക.', 'p.same': 'ഇത് ഇപ്പോഴുള്ള വാക്കുകൾ തന്നെയാണ്.',
    'st.pending': 'അംഗീകാരത്തിനായി കാത്തിരിക്കുന്നു', 'st.approved': 'അംഗീകരിച്ചു', 'st.rejected': 'ഉപയോഗിച്ചില്ല', 'st.withdrawn': 'പിൻവലിച്ചു',
    withdraw: 'പിൻവലിക്കുക', search: 'തിരയുക', none: 'ഇവിടെ ഇതുവരെ ഒന്നുമില്ല.', said: 'FitVerse പറഞ്ഞത്: {reason}', close: 'അടയ്ക്കുക',
    hidden: 'ബോക്സുകൾക്കുള്ളിലെ സൂചനകൾ പോലുള്ള ചില എഴുത്തുകളിൽ തൊടാനാകില്ല. അവ ഇവിടെ കണ്ടെത്താം.', lines: '{n} വരികൾ', failed: 'അത് നടന്നില്ല. വീണ്ടും ശ്രമിക്കുക.',
    open: 'തുറക്കുക', notLang: 'ഈ എഴുത്ത് {lang}-ലാണ്. നിങ്ങൾ റിവ്യൂ ചെയ്യുന്നത് {langs}.',
    server: 'സന്ദേശങ്ങൾ, ഇമെയിലുകൾ', serverTitle: 'സന്ദേശങ്ങൾ, ഇമെയിലുകൾ, ഫിറ്റ് വാക്യങ്ങൾ', serverIntro: 'ഇവ FitVerse സെർവറിൽ നിന്ന് വരുന്നു. പിശക് സന്ദേശങ്ങൾ, ഇമെയിലുകൾ പോലുള്ള ചിലത് ഇടയ്ക്ക് മാത്രമേ കാണൂ, അതിനാൽ അവ ഇവിടെ കണ്ടെത്താം.', 'g.msg': 'സന്ദേശങ്ങൾ', 'g.fit': 'ഫിറ്റ് വാക്യങ്ങൾ', 'g.zone': 'ഫിറ്റ് വാക്യങ്ങളിലെ വാക്കുകൾ', 'g.name': 'അളവുകളുടെ പേരുകൾ', 'g.scan': 'ബോഡി സ്കാൻ കുറിപ്പുകൾ', 'g.email': 'ഇമെയിലുകൾ', about: 'ഈ വരിയെക്കുറിച്ച്',
  },
})

const REVIEW_KEY = 'fv.review'
type Panel = 'page' | 'mine' | 'server'
const langName = (l: Lang) => LANGS.find((x) => x.code === l)!.name

// ------------------------------------------------------------------ approved wording, for everyone

/** Keeps approved wording for the current language up to date (checked every few minutes). */
export function WordingLoader() {
  const lang = useLang()
  const q = useQuery({ queryKey: ['wording', lang], queryFn: () => wording.live(lang), staleTime: 3 * 60_000, refetchInterval: 10 * 60_000, retry: 1 })
  useEffect(() => { if (q.data) useWording.getState().setLines(lang, q.data.lines) }, [q.data, lang])
  return null
}

// ------------------------------------------------------------------ review mode, for reviewers

export function ReviewMode() {
  const { data: me } = useMe()
  const langs = me?.reviewLanguages ?? []
  if (!langs.length) return null
  return <Reviewing langs={langs} />
}

function Reviewing({ langs }: { langs: Lang[] }) {
  const t = useT(W)
  const lang = useLang()
  const toast = useToast()
  const qc = useQueryClient()
  const reduce = useReducedMotion()
  const { reviewing, preview, setReviewing, setPreview, setMine } = useWording()
  const [tapping, setTapping] = useState(true)
  const [open, setOpen] = useState(false)
  const [panelAt, setPanelAt] = useState<{ kind: Panel; path: string } | null>(null)
  const [editing, setEditing] = useState<Line | null>(null)
  const [box, setBox] = useState<DOMRect | null>(null)
  const location = useLocation()
  const mine = useQuery({ queryKey: ['wording-mine'], queryFn: wording.mine, enabled: reviewing, staleTime: 30_000 })
  const latest = useMemo(() => {
    const m = new Map<string, WordingSuggestion>()
    for (const s of mine.data?.suggestions ?? []) if (s.status !== 'withdrawn' && !m.has(`${s.lang}|${s.lineId}`)) m.set(`${s.lang}|${s.lineId}`, s)
    return m
  }, [mine.data])
  const mineLangs = langs.map(langName).join(', ')
  const reviewsThis = langs.includes(lang)
  // the server's sentences in this language, so their marks can be traced and the list can show them
  const server = useQuery({ queryKey: ['server-lines', lang], queryFn: () => wording.serverLines(lang), enabled: reviewing && reviewsThis, staleTime: 60_000 })
  useEffect(() => {
    setServerLines((server.data?.lines ?? []).map((l) => ({ ...l, lang })))
  }, [server.data, lang])

  // review mode survives a reload; it is only ever on for reviewers
  useEffect(() => { try { if (localStorage.getItem(REVIEW_KEY) === '1') setReviewing(true) } catch { /* blocked */ } }, [setReviewing])
  useEffect(() => () => { useWording.getState().setReviewing(false) }, [])
  // the browser test measures tap accuracy with the same functions (only while a reviewer has review mode on)
  useEffect(() => {
    if (!reviewing) return
    const w = window as unknown as { __fvReview?: unknown }
    w.__fvReview = { lineAt, linesOnScreen, shownLine }
    return () => { delete w.__fvReview }
  }, [reviewing])
  useEffect(() => {
    const pending: Record<string, string> = {}
    for (const s of mine.data?.suggestions ?? []) if (s.status === 'pending') pending[`${s.lang}|${s.lineId}`] = s.text
    setMine(pending)
  }, [mine.data, setMine])
  const panel = panelAt?.path === location.pathname ? panelAt.kind : null          // a new page closes the panel
  const setPanel = (kind: Panel | null) => setPanelAt(kind ? { kind, path: location.pathname } : null)

  const toggle = () => {
    const on = !reviewing
    setReviewing(on)
    try { localStorage.setItem(REVIEW_KEY, on ? '1' : '0') } catch { /* blocked */ }
    setOpen(on)
    // fetch the server's text again, marked (review on) or plain (review off)
    qc.invalidateQueries({ predicate: (q) => !['wording', 'wording-mine', 'server-lines', 'me'].includes(String(q.queryKey[0])) })
  }

  // tap to suggest: while on, taps on text open the editor instead of doing what they normally do
  const active = reviewing && tapping && !editing
  useEffect(() => {
    if (!active) return
    let raf = 0
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const hit = lineAt(e.clientX, e.clientY)
        setBox(hit ? hit.el.getBoundingClientRect() : null)
      })
    }
    const stop = (e: Event) => {
      const target = e.target as Element | null
      if (target?.closest?.('[data-review-ui]')) return
      e.preventDefault()
      e.stopPropagation()
    }
    const click = (e: MouseEvent) => {
      const target = e.target as Element | null
      if (target?.closest?.('[data-review-ui]')) return
      e.preventDefault()
      e.stopPropagation()
      const hit = lineAt(e.clientX, e.clientY)
      if (!hit) return
      if (!langs.includes(hit.line.lang)) { toast(t('notLang', { lang: langName(hit.line.lang), langs: mineLangs })); return }
      setEditing(hit.line)
      setOpen(false)                                       // fold the tools away so they don't cover the page
    }
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('click', click, true)
    for (const ev of ['mousedown', 'pointerup', 'submit', 'auxclick', 'dblclick']) window.addEventListener(ev, stop, true)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('click', click, true)
      for (const ev of ['mousedown', 'pointerup', 'submit', 'auxclick', 'dblclick']) window.removeEventListener(ev, stop, true)
    }
  }, [active, langs, mineLangs, t, toast])

  return (
    <div data-review-ui>
      {active && box && (
        <div aria-hidden className="pointer-events-none fixed z-[85] rounded-lg ring-2 ring-peacock ring-offset-2 ring-offset-transparent transition-all duration-100"
          style={{ left: box.left - 3, top: box.top - 3, width: box.width + 6, height: box.height + 6 }} data-testid="review-highlight" />
      )}

      {/* the dock */}
      <div className="fixed bottom-4 left-4 z-[86] flex max-w-[calc(100vw-2rem)] flex-col items-start gap-2" data-testid="review-dock">
        <AnimatePresence>
          {reviewing && open && (
            <motion.div initial={reduce ? false : { opacity: 0, y: 14, rotateX: -30 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} exit={{ opacity: 0, y: 10 }}
              style={{ transformPerspective: 800, transformOrigin: '50% 100%' }}
              className="w-[min(22rem,calc(100vw-2rem))] rounded-[24px] bg-ink p-3 text-ivory shadow-[0_24px_48px_-20px_rgb(0_0_0/.7)] ring-1 ring-ivory/10" data-testid="review-tools">
              {reviewsThis ? (
                <>
                  <div className="grid grid-cols-2 gap-1 rounded-2xl bg-ivory/10 p-1" role="radiogroup" aria-label={t('dock')}>
                    {([[true, 'tap', Hand], [false, 'use', MousePointer2]] as const).map(([v, k, Icon]) => (
                      <button key={k} type="button" role="radio" aria-checked={tapping === v} onClick={() => { setTapping(v); if (v && window.innerWidth < 640) setOpen(false) }} data-testid={`review-${k}`}
                        className={cn('relative flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-bold transition-colors', tapping === v ? 'text-ink' : 'text-ivory/75 hover:text-ivory')}>
                        {tapping === v && <motion.span layoutId="review-mode-pill" className="absolute inset-0 rounded-xl bg-marigold shadow-[0_3px_0_#a86a12]" transition={{ type: 'spring', stiffness: 420, damping: 32 }} />}
                        <Icon className="relative size-4" aria-hidden /><span className="relative">{t(k)}</span>
                      </button>
                    ))}
                  </div>
                  {tapping && <p className="mt-2 px-1 text-xs text-ivory/70">{t('tapHint')}</p>}
                  <label className="mt-2 flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-2xl px-2 text-sm font-bold hover:bg-ivory/5">
                    <span className="flex items-center gap-2"><Eye className="size-4" aria-hidden /> {t('preview')}</span>
                    <input type="checkbox" role="switch" checked={preview} onChange={(e) => setPreview(e.target.checked)} className="peer sr-only" data-testid="review-preview" />
                    <span aria-hidden className="relative h-6 w-11 rounded-full bg-ivory/20 transition-colors peer-checked:bg-peacock peer-focus-visible:ring-2 peer-focus-visible:ring-marigold
                      after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-ivory after:shadow after:transition-transform peer-checked:after:translate-x-5" />
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <DockButton onClick={() => setPanel('page')} testid="review-on-page"><List className="size-4" aria-hidden /> {t('onPage')}</DockButton>
                    <DockButton onClick={() => setPanel('mine')} testid="review-mine"><PenLine className="size-4" aria-hidden /> {t('mine')}
                      {!!mine.data?.suggestions.filter((s) => s.status === 'pending').length && (
                        <span className="rounded-full bg-marigold px-1.5 text-xs text-ink">{mine.data.suggestions.filter((s) => s.status === 'pending').length}</span>)}
                    </DockButton>
                    <span className="col-span-2"><DockButton onClick={() => setPanel('server')} testid="review-server"><MessageSquareText className="size-4" aria-hidden /> {t('server')}</DockButton></span>
                  </div>
                </>
              ) : (
                <div className="p-1">
                  <p className="text-sm">{t('notYours', { langs: mineLangs })}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {langs.map((l) => (
                      <button key={l} type="button" onClick={() => useLangStore.getState().set(l)} className="min-h-11 rounded-2xl bg-marigold px-4 text-sm font-bold text-ink shadow-[0_3px_0_#a86a12] active:translate-y-0.5 active:shadow-none">
                        {langName(l)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex items-center gap-2">
          <button type="button" onClick={toggle} aria-pressed={reviewing} data-testid="review-toggle"
            className={cn('group relative rounded-full pb-[4px] font-bold', reviewing ? 'bg-[#0b5f59]' : 'bg-ink-2')}>
            <span className={cn('flex min-h-12 items-center gap-2 rounded-full px-4 text-sm transition-transform duration-150 -translate-y-1 group-hover:-translate-y-1.5 group-active:translate-y-0',
              reviewing ? 'bg-peacock text-ivory' : 'bg-ink text-ivory')}>
              <Languages className="size-4" aria-hidden /> {reviewing ? t('on') : t('off')}
            </span>
          </button>
          {reviewing && (
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={t('dock')} data-testid="review-expand"
              className="grid size-12 place-items-center rounded-full bg-ink text-ivory shadow-lg transition-transform hover:-translate-y-0.5">
              <ChevronUp className={cn('size-5 transition-transform', !open && 'rotate-180')} aria-hidden />
            </button>
          )}
        </div>
      </div>

      <AnimatePresence>
        {panel && (
          <Sheet key={panel} title={panel === 'page' ? t('onPage') : panel === 'server' ? t('serverTitle') : t('mine')} onClose={() => setPanel(null)} testid={`review-panel-${panel}`}>
            {panel === 'page'
              ? <OnPage langs={langs} latest={latest} onPick={(l) => { setPanel(null); setEditing(l) }} />
              : panel === 'server'
                ? <ServerList lines={(server.data?.lines ?? []).map((l) => ({ ...l, lang }))} loading={server.isPending} latest={latest} onPick={(l) => { setPanel(null); setEditing(l) }} />
                : <Mine items={mine.data?.suggestions ?? []} onChanged={() => qc.invalidateQueries({ queryKey: ['wording-mine'] })} />}
          </Sheet>
        )}
        {editing && (
          <Sheet key="edit" title={t('title')} onClose={() => setEditing(null)} testid="review-editor">
            <Editor line={editing} latest={latest.get(`${editing.lang}|${editing.id}`)} onDone={() => {
              setEditing(null)
              toast(t('sent'))
              qc.invalidateQueries({ queryKey: ['wording-mine'] })
            }} />
          </Sheet>
        )}
      </AnimatePresence>
    </div>
  )
}

function DockButton({ children, onClick, testid }: { children: ReactNode; onClick: () => void; testid: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testid}
      className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl bg-ivory/10 px-2 text-xs font-bold leading-tight shadow-[inset_0_1px_0_rgb(255_255_255/.12),0_3px_0_rgb(0_0_0/.35)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5">
      {children}
    </button>
  )
}

function Sheet({ title, children, onClose, testid }: { title: string; children: ReactNode; onClose: () => void; testid: string }) {
  const t = useT(W)
  const reduce = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('textarea, input, button')?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('keydown', key); prev?.focus?.() }
  }, [onClose])
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} data-review-ui
      className="fixed inset-0 z-[95] grid items-end bg-ink/60 backdrop-blur-sm sm:place-items-center sm:p-4" onClick={onClose}>
      <motion.div ref={ref} role="dialog" aria-modal aria-label={title} data-testid={testid} onClick={(e) => e.stopPropagation()}
        initial={reduce ? false : { y: 40, rotateX: 12, opacity: 0 }} animate={{ y: 0, rotateX: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 28 }} style={{ transformPerspective: 1000 }}
        className="max-h-[88vh] w-full overflow-y-auto rounded-t-[28px] bg-paper p-5 shadow-2xl sm:max-w-xl sm:rounded-[28px] sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-2xl leading-tight">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('close')} className="grid size-11 shrink-0 place-items-center rounded-full bg-sand transition-transform hover:rotate-90"><X className="size-5" aria-hidden /></button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  )
}

/** "{size}" and "<b>" shown as chips, so blanks and marks are easy to see. */
function Marked({ text }: { text: string }) {
  const parts = unmark(text).split(/(\{\w+\}|<\/?\w+>)/g)
  return <>{parts.map((p, i) => /^(\{\w+\}|<\/?\w+>)$/.test(p)
    ? <code key={i} className="mx-0.5 rounded-md bg-peacock/12 px-1 py-px font-mono text-[0.85em] text-peacock">{p}</code>
    : <span key={i}>{p}</span>)}</>
}

function Editor({ line, latest, onDone }: { line: Line; latest?: WordingSuggestion; onDone: () => void }) {
  const t = useT(W)
  const location = useLocation()
  const start = latest?.status === 'pending' ? latest.text : line.now
  const [text, setText] = useState(unmark(start))
  const [note, setNote] = useState(latest?.status === 'pending' ? latest.note ?? '' : '')
  const problems = wordingProblems(line.english, text, line.now, line.builtIn)
  const hasBlanks = /\{\w+\}/.test(line.english)
  const hasMarks = /<\w+>/.test(line.english)
  const send = useMutation({
    mutationFn: () => wording.suggest({ lang: line.lang, lineId: line.id, key: line.key, english: line.english, before: unmark(line.now),
      builtIn: line.builtIn, text, note: note.trim() || undefined, page: location.pathname }),
    onSuccess: onDone,
  })
  const err = send.error instanceof ApiError ? (send.error.fields?.text ?? send.error.message) : send.error ? t('failed') : null
  return (
    <form className="mt-4 grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!problems.length) send.mutate() }}>
      <div className="grid gap-2 rounded-2xl bg-white p-4 ring-1 ring-ink/8">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">{t('english')}</p>
        <p className="whitespace-pre-line text-[15px]" lang="en" data-testid="review-english"><Marked text={line.english} /></p>
        <p className="mt-1 text-xs font-bold uppercase tracking-[0.12em] text-muted">{t('now')}</p>
        <p className="whitespace-pre-line text-[15px]" lang={line.lang} data-testid="review-now"><Marked text={line.now} /></p>
        {line.hint && (
          <p className="mt-1 rounded-xl bg-peacock/8 px-3 py-2 text-sm" data-testid="review-hint">
            <b className="mr-1">{t('about')}:</b><span lang="en"><Marked text={line.hint} /></span>
          </p>
        )}
      </div>
      {latest && latest.status !== 'pending' && (
        <p className={cn('rounded-2xl px-4 py-3 text-sm', latest.status === 'approved' ? 'bg-ideal/12' : 'bg-sand')}>
          <b>{t(`st.${latest.status}`)}</b>: <span lang={line.lang}>{latest.text}</span>
          {latest.reason && <span className="block text-muted">{t('said', { reason: latest.reason })}</span>}
        </p>
      )}
      <label className="grid gap-1.5 text-sm font-bold">{t('yours')}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={line.group === 'email' ? 10 : 3} lang={line.lang} maxLength={1300} data-testid="review-text"
          aria-invalid={problems.some((p) => p !== 'same') || undefined}
          className="min-h-24 rounded-2xl border-2 border-ink/15 bg-white px-4 py-3 text-base font-normal leading-relaxed outline-none focus:border-marigold" />
      </label>
      {(hasBlanks || hasMarks) && (
        <ul className="grid gap-1.5 text-sm" data-testid="review-checks">
          {hasBlanks && <Check1 ok={!problems.includes('blanks')} text={problems.includes('blanks') ? t('p.blanks') : t('blanksHelp')} />}
          {hasMarks && <Check1 ok={!problems.includes('marks')} text={problems.includes('marks') ? t('p.marks') : t('marksHelp')} />}
        </ul>
      )}
      {(problems.includes('same') || problems.includes('empty') || problems.includes('long')) && (
        <p className="text-sm text-muted" data-testid="review-problem">{t(`p.${problems.find((p) => p === 'empty' || p === 'long' || p === 'same')!}`)}</p>
      )}
      <label className="grid gap-1.5 text-sm font-bold">{t('note')}
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} data-testid="review-note"
          className="min-h-12 rounded-2xl border-2 border-ink/15 bg-white px-4 font-normal outline-none focus:border-marigold" />
      </label>
      {err && <p role="alert" className="rounded-2xl bg-snug/12 px-4 py-3 text-sm text-kumkum-deep">{err}</p>}
      <DepthButton type="submit" busy={send.isPending} disabled={problems.length > 0} data-testid="review-send">{t('send')}</DepthButton>
    </form>
  )
}

function Check1({ ok, text }: { ok: boolean; text: string }) {
  return (
    <li className={cn('flex items-start gap-2 rounded-xl px-3 py-2', ok ? 'bg-ideal/10' : 'bg-snug/12 text-kumkum-deep')} data-ok={ok}>
      {ok ? <Check className="mt-0.5 size-4 shrink-0 text-ideal" aria-hidden /> : <X className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span><Marked text={text} /></span>
    </li>
  )
}

function StatusBadge({ s }: { s: WordingSuggestion['status'] }) {
  const t = useT(W)
  return (
    <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-xs font-bold', {
      'bg-marigold/25 text-ink': s === 'pending', 'bg-ideal/15 text-ideal': s === 'approved', 'bg-sand text-muted': s === 'rejected' || s === 'withdrawn' })}
      data-testid="review-status">{t(`st.${s}`)}</span>
  )
}

function OnPage({ langs, latest, onPick }: { langs: Lang[]; latest: Map<string, WordingSuggestion>; onPick: (l: Line) => void }) {
  const t = useT(W)
  const [q, setQ] = useState('')
  const [all] = useState(() => linesOnScreen().filter((l) => langs.includes(l.lang)))
  const shown = all.filter((l) => !q || (unmark(l.now) + ' ' + l.english).toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="mt-4">
      <p className="text-sm text-muted">{t('hidden')}</p>
      <label className="relative mt-3 block">
        <span className="sr-only">{t('search')}</span>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} type="search" aria-label={t('search')} data-testid="review-search"
          className="min-h-12 w-full rounded-2xl border-2 border-ink/15 bg-white pr-4 pl-10 outline-none focus:border-marigold" />
      </label>
      <p className="mt-2 text-xs font-bold text-muted">{t('lines', { n: shown.length })}</p>
      {shown.length ? (
        <ul className="mt-2 grid gap-2">
          {shown.map((l) => {
            const s = latest.get(`${l.lang}|${l.id}`)
            return (
              <li key={`${l.lang}|${l.id}`}>
                <button type="button" onClick={() => onPick(l)} data-testid="review-line" data-key={l.key}
                  className="flex w-full items-start justify-between gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-ink/8 transition hover:-translate-y-0.5 hover:ring-marigold">
                  <span className="min-w-0">
                    <span className="block break-words" lang={l.lang}><Marked text={l.now} /></span>
                    <span className="mt-0.5 block truncate text-xs text-muted" lang="en">{l.english}</span>
                  </span>
                  {s && <StatusBadge s={s.status} />}
                </button>
              </li>
            )
          })}
        </ul>
      ) : <p className="mt-4 text-muted">{t('none')}</p>}
    </div>
  )
}

function Mine({ items, onChanged }: { items: WordingSuggestion[]; onChanged: () => void }) {
  const t = useT(W)
  const withdraw = useMutation({ mutationFn: (id: number) => wording.withdraw(id), onSuccess: onChanged })
  const list = items.filter((s) => s.status !== 'withdrawn')
  return list.length ? (
    <ul className="mt-4 grid gap-2">
      {list.map((s) => (
        <li key={s.id} className="rounded-2xl bg-white p-4 ring-1 ring-ink/8" data-testid="review-mine-item">
          <div className="flex items-start justify-between gap-3">
            <p className="min-w-0 break-words" lang={s.lang}><Marked text={s.text} /></p>
            <StatusBadge s={s.status} />
          </div>
          <p className="mt-1 text-xs text-muted"><span lang={s.lang}>{s.before}</span> · <span lang="en">{s.english}</span></p>
          {s.reason && <p className="mt-2 text-sm">{t('said', { reason: s.reason })}</p>}
          {s.status === 'pending' && (
            <button type="button" onClick={() => withdraw.mutate(s.id)} disabled={withdraw.isPending}
              className="mt-2 min-h-10 rounded-xl bg-sand px-3 text-sm font-bold transition-transform hover:-translate-y-0.5">{t('withdraw')}</button>
          )}
        </li>
      ))}
    </ul>
  ) : <p className="mt-4 text-muted">{t('none')}</p>
}

/** Every server sentence in the reviewer's language, by kind: messages and emails that may never show on screen. */
function ServerList({ lines, loading, latest, onPick }: { lines: Line[]; loading: boolean; latest: Map<string, WordingSuggestion>; onPick: (l: Line) => void }) {
  const t = useT(W)
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('msg')
  const groups = ['msg', 'fit', 'zone', 'name', 'scan', 'email'] as const
  const found = lines.filter((l) => (q ? (unmark(l.now) + ' ' + l.english).toLowerCase().includes(q.toLowerCase()) : l.group === group))
  return (
    <div className="mt-4">
      <p className="text-sm text-muted">{t('serverIntro')}</p>
      <label className="relative mt-3 block">
        <span className="sr-only">{t('search')}</span>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} type="search" aria-label={t('search')} data-testid="review-server-search"
          className="min-h-12 w-full rounded-2xl border-2 border-ink/15 bg-white pr-4 pl-10 outline-none focus:border-marigold" />
      </label>
      {!q && (
        <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label={t('serverTitle')}>
          {groups.filter((g) => lines.some((l) => l.group === g)).map((g) => (
            <button key={g} type="button" role="radio" aria-checked={group === g} onClick={() => setGroup(g)} data-testid={`review-group-${g}`}
              className={cn('min-h-10 rounded-full px-3 text-sm font-bold transition-transform hover:-translate-y-0.5',
                group === g ? 'bg-ink text-ivory shadow-[0_3px_0_#000]' : 'bg-white ring-1 ring-ink/15')}>
              {t(`g.${g}`)} <span className="opacity-60">{lines.filter((l) => l.group === g).length}</span>
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs font-bold text-muted">{t('lines', { n: found.length })}</p>
      {loading ? <p className="mt-4 text-muted">…</p> : found.length ? (
        <ul className="mt-2 grid gap-2">
          {found.map((l) => {
            const s = latest.get(`${l.lang}|${l.id}`)
            return (
              <li key={l.id}>
                <button type="button" onClick={() => onPick(l)} data-testid="review-server-line" data-key={l.key}
                  className="flex w-full items-start justify-between gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-ink/8 transition hover:-translate-y-0.5 hover:ring-marigold">
                  <span className="min-w-0">
                    <span className="line-clamp-3 block break-words" lang={l.lang}><Marked text={l.now} /></span>
                    <span className="mt-0.5 block truncate text-xs text-muted" lang="en">{l.english}</span>
                  </span>
                  {s && <StatusBadge s={s.status} />}
                </button>
              </li>
            )
          })}
        </ul>
      ) : <p className="mt-4 text-muted">{t('none')}</p>}
    </div>
  )
}
