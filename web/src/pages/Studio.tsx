import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { BadgeCheck, BarChart3, CalendarHeart, Camera, ClipboardList, Factory, Fingerprint, Flame, Gem, Inbox, Languages, PenTool, Palette, Ruler, Scissors, Settings2, Shirt, ShoppingBag, Store, Users, WandSparkles, Wand2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'
import { TiltCard } from '../components/TiltCard'
import { useToast } from '../components/Toast'
import { api, store } from '../lib/api'
import { firstName, useMe } from '../lib/auth'
import { cn } from '../lib/cn'
import { useCommon, useT, words, zoneName, type Lang } from '../lib/i18n'

const W = words({
  en: {
    morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', ring: 'Profile {n}% complete', welcome: 'Welcome to FitVerse, {name}',
    kicker: 'Your fit studio', hasProfile: 'Your measurements are saved. Try clothes on, or check your numbers.',
    noProfile: 'Start with Body Scan: two photos and your height, about a minute.', step1: 'Account and privacy promise', step2: 'Body measurements',
    step3: 'First Fit Check', myVerified: 'My Fit Verified', sizeOf: '{product} · size {size}', freeUntil: 'Free exchange until {date}', used: 'Used', expired: 'Expired',
    'scan.title': 'Body Scan', 'scan.line': 'Two photos and your height give your measurements.', 'scan.cta': 'Start Body Scan',
    'trial.title': 'Live Trial Room', 'trial.line': 'Upload a cloth photo and see it on you, live on camera.', 'trial.cta': 'Open Trial Room',
    'acc.title': 'Accessory Try-On', 'acc.line': 'Glasses, jhumkas, necklaces, watches and rings, live on camera. Frame Fit for glasses.', 'acc.cta': 'Try accessories',
    'colours.title': 'Colours That Suit You', 'colours.line': 'One selfie and three questions: your skin tone, undertone and face shape, and the colours, lipsticks and frames that suit you.', 'colours.cta': 'Find my colours',
    'look.title': 'Complete Look', 'look.line': 'Hair colour and makeup, live in the Trial Room, matched to your outfit and occasion. Save, compare and share looks.', 'look.cta': 'Plan a look',
    'design.title': 'Design Studio', 'design.line': 'Design a kurta, blouse, shirt or dress, see it in 3D and on you, and print a spec sheet your tailor can stitch from.', 'design.cta': 'Start designing',
    'trends.title': 'Trend Board', 'trends.line': 'Vote for designs you love, remix them, and see what is rising.', 'trends.cta': 'Open Trend Board',
    'tailor.title': 'Tailor Connect', 'tailor.line': 'Find a tailor near you for alterations or to stitch your design, with your exact measurements.', 'tailor.cta': 'Find a tailor',
    'orders.title': 'My orders', 'orders.line': 'Your alterations and stitching: progress, messages with the tailor, and ratings.', 'orders.cta': 'View orders',
    'shop.title': 'Creator Shop', 'shop.line': 'Buy designs from other designers, or sell your own published designs.', 'shop.cta': 'Open the shop',
    'requests.title': 'Requests', 'requests.line': 'Brands asking to produce your designs, buyers for your designs, and what you asked to buy.', 'requests.cta': 'View requests',
    'bulk.title': 'Bulk Fitting', 'bulk.line': 'Schools, hospitals and companies: size everyone from one link and get the totals.', 'bulk.cta': 'Start a fitting',
    'desk.title': 'Tailor Desk', 'desk.line': 'Are you a tailor? Put your shop on FitVerse and take orders with exact measurements.', 'desk.cta': 'Open Tailor Desk',
    'wardrobe.title': 'My Wardrobe', 'wardrobe.line': 'Photograph your clothes; they are cut out and tagged, and outfits are planned for you.', 'wardrobe.cta': 'Open wardrobe',
    'occasions.title': 'Occasion Planner', 'occasions.line': 'Weddings, office, temple and trips: outfits that suit, and a packing list.', 'occasions.cta': 'Plan an occasion',
    'family.title': 'Family Board', 'family.line': 'Plan matching outfits together and vote from WhatsApp.', 'family.cta': 'Open Family Board',
    'fitid.title': 'My Fit ID', 'fitid.line': 'Shops that show your size, what they can see, and who looked. Take access back any time.', 'fitid.cta': 'Open Fit ID',
    'sizes.title': 'My sizes', 'sizes.line': "Sizes you wear in other brands, and the Size Translator: your size in a brand you haven't tried.", 'sizes.cta': 'Open My sizes',
    'report.title': 'India Size Report', 'report.line': 'How Indian bodies spread across sizes, from people who chose to be counted.', 'report.cta': 'See the report',
    'measure.title': 'My Measurements', 'measure.line': 'See, correct or type in your numbers.', 'measure.cta': 'View measurements',
    'settings.title': 'Account & Privacy', 'settings.line': 'Your name, language, sessions, and deleting everything.', 'settings.cta': 'Open settings',
    'brand.title': 'Brand Hub', 'brand.line': 'For shops and brands: products, QR Trial Tags, Fit Verified and insights.', 'brand.cta': 'Open Brand Hub',
    'maker.title': 'Maker Network', 'maker.line': "For brands: produce the most-voted Trend Board designs, with the designer's agreement and credit.", 'maker.cta': 'Open Maker Network',
    english: '',
  },
  ta: {
    morning: 'காலை வணக்கம்', afternoon: 'மதிய வணக்கம்', evening: 'மாலை வணக்கம்', ring: 'சுயவிவரம் {n}% நிறைவு', welcome: 'FitVerse-க்கு வருக, {name}',
    kicker: 'உங்கள் ஃபிட் ஸ்டுடியோ', hasProfile: 'உங்கள் அளவுகள் சேமிக்கப்பட்டுள்ளன. ஆடைகளை அணிந்து பாருங்கள், அல்லது உங்கள் அளவுகளைச் சரிபாருங்கள்.',
    noProfile: 'பாடி ஸ்கேனுடன் தொடங்குங்கள்: இரண்டு படங்களும் உங்கள் உயரமும், சுமார் ஒரு நிமிடம்.', step1: 'கணக்கும் தனியுரிமை உறுதிமொழியும்', step2: 'உடல் அளவுகள்',
    step3: 'முதல் ஃபிட் செக்', myVerified: 'என் ஃபிட் வெரிஃபைடு', sizeOf: '{product} · சைஸ் {size}', freeUntil: '{date} வரை இலவச மாற்றம்', used: 'பயன்படுத்தப்பட்டது', expired: 'காலாவதியானது',
    'scan.title': 'பாடி ஸ்கேன்', 'scan.line': 'இரண்டு படங்களும் உங்கள் உயரமும் கொடுத்தால் உங்கள் அளவுகள் கிடைக்கும்.', 'scan.cta': 'பாடி ஸ்கேன் தொடங்கு',
    'trial.title': 'லைவ் டிரையல் ரூம்', 'trial.line': 'ஒரு ஆடையின் படத்தைப் பதிவேற்றி, கேமராவில் நேரலையாக உங்கள் மீது பாருங்கள்.', 'trial.cta': 'டிரையல் ரூம் திற',
    'acc.title': 'அணிகலன் முயற்சி', 'acc.line': 'கண்ணாடி, ஜிமிக்கி, நெக்லஸ், கடிகாரம், மோதிரம் — கேமராவில் நேரலையாக. கண்ணாடிக்கு ஃப்ரேம் ஃபிட்.', 'acc.cta': 'அணிகலன்களை முயலு',
    'colours.title': 'உங்களுக்கு ஏற்ற நிறங்கள்', 'colours.line': 'ஒரு செல்ஃபியும் மூன்று கேள்விகளும்: உங்கள் தோல் நிறம், அடிநிறம், முக வடிவம், உங்களுக்கு ஏற்ற நிறங்கள், லிப்ஸ்டிக், ஃப்ரேம்கள்.', 'colours.cta': 'என் நிறங்களைக் கண்டுபிடி',
    'look.title': 'முழுத் தோற்றம்', 'look.line': 'முடி நிறமும் மேக்கப்பும், டிரையல் ரூமில் நேரலையாக, உங்கள் ஆடைக்கும் நிகழ்வுக்கும் ஏற்ப. தோற்றங்களைச் சேமி, ஒப்பிடு, பகிர்.', 'look.cta': 'தோற்றம் திட்டமிடு',
    'design.title': 'டிசைன் ஸ்டுடியோ', 'design.line': 'குர்தா, ரவிக்கை, சட்டை அல்லது டிரஸ் வடிவமைத்து, 3D-யிலும் உங்கள் மீதும் பாருங்கள்; தையல்காரர் தைக்க விவரத் தாளை அச்சிடுங்கள்.', 'design.cta': 'வடிவமைக்கத் தொடங்கு',
    'trends.title': 'டிரெண்டு பலகை', 'trends.line': 'பிடித்த டிசைன்களுக்கு வாக்களியுங்கள், மாற்றி அமையுங்கள், எது பிரபலமாகிறது என்று பாருங்கள்.', 'trends.cta': 'டிரெண்டு பலகை திற',
    'tailor.title': 'தையல்காரர் இணைப்பு', 'tailor.line': 'ஆல்டரேஷன் அல்லது உங்கள் டிசைனைத் தைக்க அருகிலுள்ள தையல்காரரை, உங்கள் சரியான அளவுகளுடன் கண்டுபிடியுங்கள்.', 'tailor.cta': 'தையல்காரரைக் கண்டுபிடி',
    'orders.title': 'என் ஆர்டர்கள்', 'orders.line': 'உங்கள் ஆல்டரேஷனும் தையலும்: முன்னேற்றம், தையல்காரருடன் செய்திகள், மதிப்பீடுகள்.', 'orders.cta': 'ஆர்டர்களைப் பார்',
    'shop.title': 'கிரியேட்டர் கடை', 'shop.line': 'மற்ற வடிவமைப்பாளர்களின் டிசைன்களை வாங்குங்கள், அல்லது உங்கள் டிசைன்களை விற்குங்கள்.', 'shop.cta': 'கடையைத் திற',
    'requests.title': 'கோரிக்கைகள்', 'requests.line': 'உங்கள் டிசைன்களைத் தயாரிக்கக் கேட்கும் பிராண்டுகள், வாங்க விரும்புபவர்கள், நீங்கள் வாங்கக் கேட்டவை.', 'requests.cta': 'கோரிக்கைகளைப் பார்',
    'bulk.title': 'மொத்த அளவெடுப்பு', 'bulk.line': 'பள்ளிகள், மருத்துவமனைகள், நிறுவனங்கள்: ஒரே இணைப்பில் அனைவரின் சைஸும், மொத்தக் கணக்கும்.', 'bulk.cta': 'அளவெடுப்பைத் தொடங்கு',
    'desk.title': 'தையல்காரர் மேசை', 'desk.line': 'நீங்கள் தையல்காரரா? உங்கள் கடையை FitVerse-இல் சேர்த்து, சரியான அளவுகளுடன் ஆர்டர்களைப் பெறுங்கள்.', 'desk.cta': 'தையல்காரர் மேசை திற',
    'wardrobe.title': 'என் அலமாரி', 'wardrobe.line': 'உங்கள் ஆடைகளைப் படம் எடுங்கள்; அவை தனியாகப் பிரித்து வகைப்படுத்தப்படும், உடைகள் உங்களுக்காகத் திட்டமிடப்படும்.', 'wardrobe.cta': 'அலமாரி திற',
    'occasions.title': 'நிகழ்வுத் திட்டம்', 'occasions.line': 'திருமணம், அலுவலகம், கோயில், பயணம்: ஏற்ற உடைகளும் பேக்கிங் பட்டியலும்.', 'occasions.cta': 'நிகழ்வைத் திட்டமிடு',
    'family.title': 'குடும்பப் பலகை', 'family.line': 'ஒன்றுக்கொன்று பொருந்தும் உடைகளைச் சேர்ந்து திட்டமிட்டு, WhatsApp-இலிருந்து வாக்களியுங்கள்.', 'family.cta': 'குடும்பப் பலகை திற',
    'fitid.title': 'என் ஃபிட் ஐடி', 'fitid.line': 'உங்கள் சைஸைக் காட்டும் கடைகள், அவை பார்ப்பவை, யார் பார்த்தார்கள். எப்போது வேண்டுமானாலும் அனுமதியைத் திரும்பப் பெறலாம்.', 'fitid.cta': 'ஃபிட் ஐடி திற',
    'sizes.title': 'என் சைஸ்கள்', 'sizes.line': 'மற்ற பிராண்டுகளில் நீங்கள் அணியும் சைஸ்கள், மற்றும் சைஸ் மாற்றி: நீங்கள் முயலாத பிராண்டில் உங்கள் சைஸ்.', 'sizes.cta': 'என் சைஸ்கள் திற',
    'report.title': 'இந்திய சைஸ் அறிக்கை', 'report.line': 'எண்ணப்பட ஒப்புக்கொண்டவர்களிடமிருந்து, இந்திய உடல்கள் சைஸ்களில் எப்படிப் பரவியுள்ளன.', 'report.cta': 'அறிக்கையைப் பார்',
    'measure.title': 'என் அளவுகள்', 'measure.line': 'உங்கள் அளவுகளைப் பாருங்கள், திருத்துங்கள் அல்லது தட்டச்சு செய்யுங்கள்.', 'measure.cta': 'அளவுகளைப் பார்',
    'settings.title': 'கணக்கு & தனியுரிமை', 'settings.line': 'உங்கள் பெயர், மொழி, அமர்வுகள், அனைத்தையும் நீக்குதல்.', 'settings.cta': 'அமைப்புகளைத் திற',
    'brand.title': 'பிராண்ட் ஹப்', 'brand.line': 'கடைகளுக்கும் பிராண்டுகளுக்கும்: பொருட்கள், QR டிரையல் டேக், ஃபிட் வெரிஃபைடு, புள்ளிவிவரங்கள்.', 'brand.cta': 'பிராண்ட் ஹப் திற',
    'maker.title': 'தயாரிப்பாளர் வலையமைப்பு', 'maker.line': 'பிராண்டுகளுக்கு: அதிக வாக்குப் பெற்ற டிசைன்களை, வடிவமைப்பாளரின் ஒப்புதலுடனும் பெயருடனும் தயாரியுங்கள்.', 'maker.cta': 'வலையமைப்பைத் திற',
    english: '(ஆங்கிலத்தில்)',
  },
  hi: {
    morning: 'सुप्रभात', afternoon: 'नमस्कार', evening: 'शुभ संध्या', ring: 'प्रोफ़ाइल {n}% पूरी', welcome: 'FitVerse में आपका स्वागत है, {name}',
    kicker: 'आपका फ़िट स्टूडियो', hasProfile: 'आपके नाप सेव हैं। कपड़े पहनकर देखें, या अपने नाप जाँचें।',
    noProfile: 'बॉडी स्कैन से शुरू करें: दो फ़ोटो और आपकी लंबाई, लगभग एक मिनट।', step1: 'खाता और निजता का वादा', step2: 'शरीर के नाप',
    step3: 'पहला फ़िट चेक', myVerified: 'मेरे फ़िट वेरिफ़ाइड', sizeOf: '{product} · साइज़ {size}', freeUntil: '{date} तक मुफ़्त बदलाव', used: 'इस्तेमाल हो चुका', expired: 'समय खत्म',
    'scan.title': 'बॉडी स्कैन', 'scan.line': 'दो फ़ोटो और आपकी लंबाई से आपके नाप मिल जाते हैं।', 'scan.cta': 'बॉडी स्कैन शुरू करें',
    'trial.title': 'लाइव ट्रायल रूम', 'trial.line': 'कपड़े की फ़ोटो अपलोड करें और कैमरे पर लाइव खुद पर देखें।', 'trial.cta': 'ट्रायल रूम खोलें',
    'acc.title': 'एक्सेसरी ट्राई-ऑन', 'acc.line': 'चश्मे, झुमके, हार, घड़ियाँ और अंगूठियाँ, कैमरे पर लाइव। चश्मों के लिए फ़्रेम फ़िट।', 'acc.cta': 'एक्सेसरी आज़माएँ',
    'colours.title': 'आप पर जँचने वाले रंग', 'colours.line': 'एक सेल्फ़ी और तीन सवाल: आपकी त्वचा का रंग, अंडरटोन और चेहरे का आकार, और आप पर जँचने वाले रंग, लिपस्टिक और फ़्रेम।', 'colours.cta': 'मेरे रंग ढूँढें',
    'look.title': 'पूरा लुक', 'look.line': 'बालों का रंग और मेकअप, ट्रायल रूम में लाइव, आपके कपड़ों और मौके के हिसाब से। लुक सेव करें, तुलना करें और शेयर करें।', 'look.cta': 'लुक प्लान करें',
    'design.title': 'डिज़ाइन स्टूडियो', 'design.line': 'कुर्ता, ब्लाउज़, शर्ट या ड्रेस डिज़ाइन करें, उसे 3D में और खुद पर देखें, और दर्ज़ी के लिए स्पेक शीट प्रिंट करें।', 'design.cta': 'डिज़ाइन शुरू करें',
    'trends.title': 'ट्रेंड बोर्ड', 'trends.line': 'पसंदीदा डिज़ाइनों को वोट दें, उन्हें रीमिक्स करें, और देखें क्या चलन में है।', 'trends.cta': 'ट्रेंड बोर्ड खोलें',
    'tailor.title': 'दर्ज़ी कनेक्ट', 'tailor.line': 'ऑल्टरेशन या अपना डिज़ाइन सिलवाने के लिए पास का दर्ज़ी ढूँढें, आपके सही नाप के साथ।', 'tailor.cta': 'दर्ज़ी ढूँढें',
    'orders.title': 'मेरे ऑर्डर', 'orders.line': 'आपके ऑल्टरेशन और सिलाई: प्रगति, दर्ज़ी से संदेश, और रेटिंग।', 'orders.cta': 'ऑर्डर देखें',
    'shop.title': 'क्रिएटर शॉप', 'shop.line': 'दूसरे डिज़ाइनरों के डिज़ाइन खरीदें, या अपने डिज़ाइन बेचें।', 'shop.cta': 'शॉप खोलें',
    'requests.title': 'अनुरोध', 'requests.line': 'आपके डिज़ाइन बनाने के इच्छुक ब्रांड, आपके डिज़ाइन के खरीदार, और जो आपने खरीदना चाहा।', 'requests.cta': 'अनुरोध देखें',
    'bulk.title': 'बल्क फ़िटिंग', 'bulk.line': 'स्कूल, अस्पताल और कंपनियाँ: एक लिंक से सबका साइज़ और कुल गिनती।', 'bulk.cta': 'फ़िटिंग शुरू करें',
    'desk.title': 'दर्ज़ी डेस्क', 'desk.line': 'आप दर्ज़ी हैं? अपनी दुकान FitVerse पर लाएँ और सही नाप के साथ ऑर्डर लें।', 'desk.cta': 'दर्ज़ी डेस्क खोलें',
    'wardrobe.title': 'मेरी अलमारी', 'wardrobe.line': 'अपने कपड़ों की फ़ोटो लें; वे अलग करके टैग किए जाते हैं, और आपके लिए आउटफ़िट प्लान होते हैं।', 'wardrobe.cta': 'अलमारी खोलें',
    'occasions.title': 'मौका प्लानर', 'occasions.line': 'शादी, दफ़्तर, मंदिर और सफ़र: जँचने वाले आउटफ़िट और पैकिंग सूची।', 'occasions.cta': 'मौका प्लान करें',
    'family.title': 'फ़ैमिली बोर्ड', 'family.line': 'मिलते-जुलते आउटफ़िट साथ मिलकर प्लान करें और WhatsApp से वोट दें।', 'family.cta': 'फ़ैमिली बोर्ड खोलें',
    'fitid.title': 'मेरी फ़िट आईडी', 'fitid.line': 'कौन-सी दुकानें आपका साइज़ दिखाती हैं, वे क्या देख सकती हैं, और किसने देखा। जब चाहें पहुँच वापस लें।', 'fitid.cta': 'फ़िट आईडी खोलें',
    'sizes.title': 'मेरे साइज़', 'sizes.line': 'दूसरे ब्रांड्स में आपके साइज़, और साइज़ कन्वर्टर: जिस ब्रांड को नहीं आज़माया, उसमें आपका साइज़।', 'sizes.cta': 'मेरे साइज़ खोलें',
    'report.title': 'इंडिया साइज़ रिपोर्ट', 'report.line': 'गिने जाने के लिए राज़ी लोगों से: भारतीय शरीर साइज़ में कैसे बँटे हैं।', 'report.cta': 'रिपोर्ट देखें',
    'measure.title': 'मेरे नाप', 'measure.line': 'अपने नाप देखें, सुधारें या खुद लिखें।', 'measure.cta': 'नाप देखें',
    'settings.title': 'खाता और निजता', 'settings.line': 'आपका नाम, भाषा, सेशन, और सब कुछ मिटाना।', 'settings.cta': 'सेटिंग खोलें',
    'brand.title': 'ब्रांड हब', 'brand.line': 'दुकानों और ब्रांड्स के लिए: प्रोडक्ट, QR ट्रायल टैग, फ़िट वेरिफ़ाइड और आँकड़े।', 'brand.cta': 'ब्रांड हब खोलें',
    'maker.title': 'मेकर नेटवर्क', 'maker.line': 'ब्रांड्स के लिए: सबसे ज़्यादा वोट वाले डिज़ाइन, डिज़ाइनर की सहमति और नाम के साथ बनाएँ।', 'maker.cta': 'मेकर नेटवर्क खोलें',
    english: '(अंग्रेज़ी में)',
  },
  te: {
    morning: 'శుభోదయం', afternoon: 'నమస్కారం', evening: 'శుభ సాయంత్రం', ring: 'ప్రొఫైల్ {n}% పూర్తయింది', welcome: 'FitVerseకు స్వాగతం, {name}',
    kicker: 'మీ ఫిట్ స్టూడియో', hasProfile: 'మీ కొలతలు సేవ్ అయ్యాయి. దుస్తులు ట్రై చేయండి, లేదా మీ కొలతలు చూడండి.',
    noProfile: 'బాడీ స్కాన్‌తో మొదలుపెట్టండి: రెండు ఫోటోలు, మీ ఎత్తు, సుమారు ఒక నిమిషం.', step1: 'ఖాతా, గోప్యతా హామీ', step2: 'శరీర కొలతలు',
    step3: 'మొదటి ఫిట్ చెక్', myVerified: 'నా ఫిట్ వెరిఫైడ్', sizeOf: '{product} · సైజు {size}', freeUntil: '{date} వరకు ఉచిత మార్పిడి', used: 'వాడారు', expired: 'గడువు ముగిసింది',
    'scan.title': 'బాడీ స్కాన్', 'scan.line': 'రెండు ఫోటోలు, మీ ఎత్తుతో మీ కొలతలు వస్తాయి.', 'scan.cta': 'బాడీ స్కాన్ ప్రారంభించండి',
    'trial.title': 'లైవ్ ట్రయల్ రూమ్', 'trial.line': 'దుస్తుల ఫోటో అప్‌లోడ్ చేసి, కెమెరాలో లైవ్‌గా మీపై చూడండి.', 'trial.cta': 'ట్రయల్ రూమ్ తెరవండి',
    'acc.title': 'యాక్సెసరీ ట్రై-ఆన్', 'acc.line': 'కళ్ళద్దాలు, జుంకాలు, నెక్లెస్‌లు, వాచీలు, ఉంగరాలు, కెమెరాలో లైవ్‌గా. కళ్ళద్దాలకు ఫ్రేమ్ ఫిట్.', 'acc.cta': 'యాక్సెసరీలు ట్రై చేయండి',
    'colours.title': 'మీకు నప్పే రంగులు', 'colours.line': 'ఒక సెల్ఫీ, మూడు ప్రశ్నలు: మీ చర్మపు రంగు, అండర్‌టోన్, ముఖ ఆకారం, మీకు నప్పే రంగులు, లిప్‌స్టిక్‌లు, ఫ్రేమ్‌లు.', 'colours.cta': 'నా రంగులు కనుగొనండి',
    'look.title': 'పూర్తి లుక్', 'look.line': 'జుట్టు రంగు, మేకప్, ట్రయల్ రూమ్‌లో లైవ్‌గా, మీ దుస్తులకు, సందర్భానికి తగ్గట్టు. లుక్‌లు సేవ్ చేయండి, పోల్చండి, షేర్ చేయండి.', 'look.cta': 'ఒక లుక్ ప్లాన్ చేయండి',
    'design.title': 'డిజైన్ స్టూడియో', 'design.line': 'కుర్తా, జాకెట్టు, చొక్కా లేదా డ్రెస్ డిజైన్ చేసి, 3Dలో, మీపై చూడండి, మీ దర్జీ కుట్టగలిగే స్పెక్ షీట్ ప్రింట్ చేయండి.', 'design.cta': 'డిజైన్ మొదలుపెట్టండి',
    'trends.title': 'ట్రెండ్ బోర్డ్', 'trends.line': 'నచ్చిన డిజైన్‌లకు ఓటు వేయండి, వాటిని మార్చండి, ఏది పెరుగుతోందో చూడండి.', 'trends.cta': 'ట్రెండ్ బోర్డ్ తెరవండి',
    'tailor.title': 'టైలర్ కనెక్ట్', 'tailor.line': 'ఆల్టరేషన్ కోసం లేదా మీ డిజైన్ కుట్టడానికి, మీ ఖచ్చితమైన కొలతలతో, దగ్గరలోని దర్జీని కనుగొనండి.', 'tailor.cta': 'దర్జీని కనుగొనండి',
    'orders.title': 'నా ఆర్డర్లు', 'orders.line': 'మీ ఆల్టరేషన్లు, కుట్టుపని: పురోగతి, దర్జీతో సందేశాలు, రేటింగ్‌లు.', 'orders.cta': 'ఆర్డర్లు చూడండి',
    'shop.title': 'క్రియేటర్ షాప్', 'shop.line': 'ఇతర డిజైనర్ల డిజైన్‌లు కొనండి, లేదా మీరు ప్రచురించిన డిజైన్‌లు అమ్మండి.', 'shop.cta': 'షాప్ తెరవండి',
    'requests.title': 'అభ్యర్థనలు', 'requests.line': 'మీ డిజైన్‌లు తయారుచేయడానికి అడిగే బ్రాండ్‌లు, మీ డిజైన్‌ల కొనుగోలుదారులు, మీరు కొనడానికి అడిగినవి.', 'requests.cta': 'అభ్యర్థనలు చూడండి',
    'bulk.title': 'బల్క్ ఫిట్టింగ్', 'bulk.line': 'స్కూళ్ళు, ఆసుపత్రులు, కంపెనీలు: ఒకే లింక్‌తో అందరి సైజులు తీసుకుని మొత్తాలు పొందండి.', 'bulk.cta': 'ఫిట్టింగ్ ప్రారంభించండి',
    'desk.title': 'టైలర్ డెస్క్', 'desk.line': 'మీరు దర్జీనా? మీ దుకాణాన్ని FitVerseలో పెట్టి, ఖచ్చితమైన కొలతలతో ఆర్డర్లు తీసుకోండి.', 'desk.cta': 'టైలర్ డెస్క్ తెరవండి',
    'wardrobe.title': 'నా వార్డ్‌రోబ్', 'wardrobe.line': 'మీ దుస్తులను ఫోటో తీయండి; అవి కత్తిరించి ట్యాగ్ చేయబడతాయి, మీ కోసం దుస్తుల జతలు ప్లాన్ చేయబడతాయి.', 'wardrobe.cta': 'వార్డ్‌రోబ్ తెరవండి',
    'occasions.title': 'సందర్భ ప్లానర్', 'occasions.line': 'పెళ్ళిళ్ళు, ఆఫీసు, గుడి, ప్రయాణాలు: నప్పే దుస్తులు, సర్దుకోవాల్సిన జాబితా.', 'occasions.cta': 'సందర్భం ప్లాన్ చేయండి',
    'family.title': 'ఫ్యామిలీ బోర్డ్', 'family.line': 'కలిసి మ్యాచింగ్ దుస్తులు ప్లాన్ చేసి, WhatsApp నుండి ఓటు వేయండి.', 'family.cta': 'ఫ్యామిలీ బోర్డ్ తెరవండి',
    'fitid.title': 'నా ఫిట్ ఐడీ', 'fitid.line': 'మీ సైజు చూపించే దుకాణాలు, అవి ఏం చూడగలవు, ఎవరు చూశారు. ఎప్పుడైనా యాక్సెస్ వెనక్కి తీసుకోండి.', 'fitid.cta': 'ఫిట్ ఐడీ తెరవండి',
    'sizes.title': 'నా సైజులు', 'sizes.line': 'ఇతర బ్రాండ్‌లలో మీరు ధరించే సైజులు, సైజ్ ట్రాన్స్‌లేటర్: మీరు ప్రయత్నించని బ్రాండ్‌లో మీ సైజు.', 'sizes.cta': 'నా సైజులు తెరవండి',
    'report.title': 'ఇండియా సైజ్ రిపోర్ట్', 'report.line': 'లెక్కించబడటానికి ఒప్పుకున్నవారి నుండి, భారతీయ శరీరాలు సైజులలో ఎలా పంచబడ్డాయో.', 'report.cta': 'రిపోర్ట్ చూడండి',
    'measure.title': 'నా కొలతలు', 'measure.line': 'మీ కొలతలు చూడండి, సరిచేయండి లేదా టైప్ చేయండి.', 'measure.cta': 'కొలతలు చూడండి',
    'settings.title': 'ఖాతా & గోప్యత', 'settings.line': 'మీ పేరు, భాష, సెషన్లు, అన్నీ తొలగించడం.', 'settings.cta': 'సెట్టింగ్‌లు తెరవండి',
    'brand.title': 'బ్రాండ్ హబ్', 'brand.line': 'దుకాణాలు, బ్రాండ్‌ల కోసం: ఉత్పత్తులు, QR ట్రయల్ ట్యాగ్‌లు, ఫిట్ వెరిఫైడ్, విశ్లేషణలు.', 'brand.cta': 'బ్రాండ్ హబ్ తెరవండి',
    'maker.title': 'మేకర్ నెట్‌వర్క్', 'maker.line': 'బ్రాండ్‌ల కోసం: డిజైనర్ అంగీకారం, క్రెడిట్‌తో, ఎక్కువ ఓట్లు వచ్చిన ట్రెండ్ బోర్డ్ డిజైన్‌లు తయారుచేయండి.', 'maker.cta': 'మేకర్ నెట్‌వర్క్ తెరవండి',
    english: '(ఇంగ్లీషులో)',
  },
  kn: {
    morning: 'ಶುಭೋದಯ', afternoon: 'ನಮಸ್ಕಾರ', evening: 'ಶುಭ ಸಂಜೆ', ring: 'ಪ್ರೊಫೈಲ್ {n}% ಪೂರ್ಣ', welcome: 'FitVerseಗೆ ಸ್ವಾಗತ, {name}',
    kicker: 'ನಿಮ್ಮ ಫಿಟ್ ಸ್ಟುಡಿಯೋ', hasProfile: 'ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ. ಉಡುಪು ಟ್ರೈ ಮಾಡಿ, ಅಥವಾ ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ನೋಡಿ.',
    noProfile: 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್‌ನಿಂದ ಶುರು ಮಾಡಿ: ಎರಡು ಫೋಟೋ ಮತ್ತು ನಿಮ್ಮ ಎತ್ತರ, ಸುಮಾರು ಒಂದು ನಿಮಿಷ.', step1: 'ಖಾತೆ ಮತ್ತು ಗೌಪ್ಯತಾ ಭರವಸೆ', step2: 'ದೇಹದ ಅಳತೆಗಳು',
    step3: 'ಮೊದಲ ಫಿಟ್ ಚೆಕ್', myVerified: 'ನನ್ನ ಫಿಟ್ ವೆರಿಫೈಡ್', sizeOf: '{product} · ಸೈಜ್ {size}', freeUntil: '{date}ರವರೆಗೆ ಉಚಿತ ಬದಲಾವಣೆ', used: 'ಬಳಸಲಾಗಿದೆ', expired: 'ಅವಧಿ ಮುಗಿದಿದೆ',
    'scan.title': 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್', 'scan.line': 'ಎರಡು ಫೋಟೋ ಮತ್ತು ನಿಮ್ಮ ಎತ್ತರದಿಂದ ನಿಮ್ಮ ಅಳತೆಗಳು ಸಿಗುತ್ತವೆ.', 'scan.cta': 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಪ್ರಾರಂಭಿಸಿ',
    'trial.title': 'ಲೈವ್ ಟ್ರಯಲ್ ರೂಮ್', 'trial.line': 'ಉಡುಪಿನ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ, ಕ್ಯಾಮೆರಾದಲ್ಲಿ ಲೈವ್ ಆಗಿ ನಿಮ್ಮ ಮೇಲೆ ನೋಡಿ.', 'trial.cta': 'ಟ್ರಯಲ್ ರೂಮ್ ತೆರೆಯಿರಿ',
    'acc.title': 'ಆಕ್ಸೆಸರಿ ಟ್ರೈ-ಆನ್', 'acc.line': 'ಕನ್ನಡಕ, ಜುಮುಕಿ, ನೆಕ್ಲೇಸ್, ವಾಚ್ ಮತ್ತು ಉಂಗುರ, ಕ್ಯಾಮೆರಾದಲ್ಲಿ ಲೈವ್ ಆಗಿ. ಕನ್ನಡಕಕ್ಕೆ ಫ್ರೇಮ್ ಫಿಟ್.', 'acc.cta': 'ಆಕ್ಸೆಸರಿ ಟ್ರೈ ಮಾಡಿ',
    'colours.title': 'ನಿಮಗೆ ಒಪ್ಪುವ ಬಣ್ಣಗಳು', 'colours.line': 'ಒಂದು ಸೆಲ್ಫಿ ಮತ್ತು ಮೂರು ಪ್ರಶ್ನೆಗಳು: ನಿಮ್ಮ ಚರ್ಮದ ಬಣ್ಣ, ಅಂಡರ್‌ಟೋನ್, ಮುಖದ ಆಕಾರ, ಮತ್ತು ನಿಮಗೆ ಒಪ್ಪುವ ಬಣ್ಣಗಳು, ಲಿಪ್‌ಸ್ಟಿಕ್‌ಗಳು, ಫ್ರೇಮ್‌ಗಳು.', 'colours.cta': 'ನನ್ನ ಬಣ್ಣಗಳನ್ನು ಹುಡುಕಿ',
    'look.title': 'ಪೂರ್ಣ ಲುಕ್', 'look.line': 'ಕೂದಲಿನ ಬಣ್ಣ ಮತ್ತು ಮೇಕಪ್, ಟ್ರಯಲ್ ರೂಮ್‌ನಲ್ಲಿ ಲೈವ್ ಆಗಿ, ನಿಮ್ಮ ಉಡುಪು ಮತ್ತು ಸಂದರ್ಭಕ್ಕೆ ತಕ್ಕಂತೆ. ಲುಕ್‌ಗಳನ್ನು ಉಳಿಸಿ, ಹೋಲಿಸಿ, ಹಂಚಿಕೊಳ್ಳಿ.', 'look.cta': 'ಒಂದು ಲುಕ್ ಯೋಜಿಸಿ',
    'design.title': 'ಡಿಸೈನ್ ಸ್ಟುಡಿಯೋ', 'design.line': 'ಕುರ್ತಾ, ರವಿಕೆ, ಶರ್ಟ್ ಅಥವಾ ಡ್ರೆಸ್ ವಿನ್ಯಾಸ ಮಾಡಿ, 3D ಯಲ್ಲಿ ಮತ್ತು ನಿಮ್ಮ ಮೇಲೆ ನೋಡಿ, ನಿಮ್ಮ ದರ್ಜಿ ಹೊಲಿಯಬಲ್ಲ ಸ್ಪೆಕ್ ಶೀಟ್ ಪ್ರಿಂಟ್ ಮಾಡಿ.', 'design.cta': 'ವಿನ್ಯಾಸ ಶುರು ಮಾಡಿ',
    'trends.title': 'ಟ್ರೆಂಡ್ ಬೋರ್ಡ್', 'trends.line': 'ಇಷ್ಟವಾದ ಡಿಸೈನ್‌ಗಳಿಗೆ ಮತ ಹಾಕಿ, ಅವನ್ನು ಬದಲಿಸಿ, ಯಾವುದು ಏರುತ್ತಿದೆ ಎಂದು ನೋಡಿ.', 'trends.cta': 'ಟ್ರೆಂಡ್ ಬೋರ್ಡ್ ತೆರೆಯಿರಿ',
    'tailor.title': 'ಟೈಲರ್ ಕನೆಕ್ಟ್', 'tailor.line': 'ಆಲ್ಟರೇಷನ್‌ಗಾಗಿ ಅಥವಾ ನಿಮ್ಮ ಡಿಸೈನ್ ಹೊಲಿಸಲು, ನಿಮ್ಮ ನಿಖರ ಅಳತೆಗಳೊಂದಿಗೆ, ಹತ್ತಿರದ ದರ್ಜಿಯನ್ನು ಹುಡುಕಿ.', 'tailor.cta': 'ದರ್ಜಿಯನ್ನು ಹುಡುಕಿ',
    'orders.title': 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು', 'orders.line': 'ನಿಮ್ಮ ಆಲ್ಟರೇಷನ್ ಮತ್ತು ಹೊಲಿಗೆ: ಪ್ರಗತಿ, ದರ್ಜಿಯೊಂದಿಗೆ ಸಂದೇಶಗಳು, ರೇಟಿಂಗ್‌ಗಳು.', 'orders.cta': 'ಆರ್ಡರ್‌ಗಳನ್ನು ನೋಡಿ',
    'shop.title': 'ಕ್ರಿಯೇಟರ್ ಶಾಪ್', 'shop.line': 'ಇತರ ವಿನ್ಯಾಸಕಾರರ ಡಿಸೈನ್‌ಗಳನ್ನು ಖರೀದಿಸಿ, ಅಥವಾ ನೀವು ಪ್ರಕಟಿಸಿದ ಡಿಸೈನ್‌ಗಳನ್ನು ಮಾರಾಟ ಮಾಡಿ.', 'shop.cta': 'ಶಾಪ್ ತೆರೆಯಿರಿ',
    'requests.title': 'ವಿನಂತಿಗಳು', 'requests.line': 'ನಿಮ್ಮ ಡಿಸೈನ್‌ಗಳನ್ನು ತಯಾರಿಸಲು ಕೇಳುವ ಬ್ರ್ಯಾಂಡ್‌ಗಳು, ನಿಮ್ಮ ಡಿಸೈನ್‌ಗಳ ಖರೀದಿದಾರರು, ಮತ್ತು ನೀವು ಖರೀದಿಸಲು ಕೇಳಿದವು.', 'requests.cta': 'ವಿನಂತಿಗಳನ್ನು ನೋಡಿ',
    'bulk.title': 'ಬಲ್ಕ್ ಫಿಟ್ಟಿಂಗ್', 'bulk.line': 'ಶಾಲೆಗಳು, ಆಸ್ಪತ್ರೆಗಳು ಮತ್ತು ಕಂಪನಿಗಳು: ಒಂದೇ ಲಿಂಕ್‌ನಿಂದ ಎಲ್ಲರ ಸೈಜ್ ತೆಗೆದು ಒಟ್ಟು ಮೊತ್ತ ಪಡೆಯಿರಿ.', 'bulk.cta': 'ಫಿಟ್ಟಿಂಗ್ ಶುರು ಮಾಡಿ',
    'desk.title': 'ಟೈಲರ್ ಡೆಸ್ಕ್', 'desk.line': 'ನೀವು ದರ್ಜಿಯೇ? ನಿಮ್ಮ ಅಂಗಡಿಯನ್ನು FitVerseನಲ್ಲಿ ಹಾಕಿ, ನಿಖರ ಅಳತೆಗಳೊಂದಿಗೆ ಆರ್ಡರ್ ಪಡೆಯಿರಿ.', 'desk.cta': 'ಟೈಲರ್ ಡೆಸ್ಕ್ ತೆರೆಯಿರಿ',
    'wardrobe.title': 'ನನ್ನ ವಾರ್ಡ್‌ರೋಬ್', 'wardrobe.line': 'ನಿಮ್ಮ ಉಡುಪುಗಳ ಫೋಟೋ ತೆಗೆಯಿರಿ; ಅವನ್ನು ಕತ್ತರಿಸಿ ಟ್ಯಾಗ್ ಮಾಡಲಾಗುತ್ತದೆ, ನಿಮಗಾಗಿ ಉಡುಪಿನ ಜೋಡಿಗಳನ್ನು ಯೋಜಿಸಲಾಗುತ್ತದೆ.', 'wardrobe.cta': 'ವಾರ್ಡ್‌ರೋಬ್ ತೆರೆಯಿರಿ',
    'occasions.title': 'ಸಂದರ್ಭ ಯೋಜಕ', 'occasions.line': 'ಮದುವೆ, ಕಚೇರಿ, ದೇವಸ್ಥಾನ ಮತ್ತು ಪ್ರವಾಸ: ಒಪ್ಪುವ ಉಡುಪುಗಳು ಮತ್ತು ಪ್ಯಾಕಿಂಗ್ ಪಟ್ಟಿ.', 'occasions.cta': 'ಸಂದರ್ಭ ಯೋಜಿಸಿ',
    'family.title': 'ಫ್ಯಾಮಿಲಿ ಬೋರ್ಡ್', 'family.line': 'ಒಟ್ಟಿಗೆ ಹೊಂದಾಣಿಕೆಯ ಉಡುಪುಗಳನ್ನು ಯೋಜಿಸಿ, WhatsApp ನಿಂದ ಮತ ಹಾಕಿ.', 'family.cta': 'ಫ್ಯಾಮಿಲಿ ಬೋರ್ಡ್ ತೆರೆಯಿರಿ',
    'fitid.title': 'ನನ್ನ ಫಿಟ್ ಐಡಿ', 'fitid.line': 'ನಿಮ್ಮ ಸೈಜ್ ತೋರಿಸುವ ಅಂಗಡಿಗಳು, ಅವು ಏನು ನೋಡಬಹುದು, ಯಾರು ನೋಡಿದರು. ಯಾವಾಗ ಬೇಕಾದರೂ ಪ್ರವೇಶ ಹಿಂಪಡೆಯಿರಿ.', 'fitid.cta': 'ಫಿಟ್ ಐಡಿ ತೆರೆಯಿರಿ',
    'sizes.title': 'ನನ್ನ ಸೈಜ್‌ಗಳು', 'sizes.line': 'ಬೇರೆ ಬ್ರ್ಯಾಂಡ್‌ಗಳಲ್ಲಿ ನೀವು ಧರಿಸುವ ಸೈಜ್‌ಗಳು, ಮತ್ತು ಸೈಜ್ ಟ್ರಾನ್ಸ್‌ಲೇಟರ್: ನೀವು ಪ್ರಯತ್ನಿಸದ ಬ್ರ್ಯಾಂಡ್‌ನಲ್ಲಿ ನಿಮ್ಮ ಸೈಜ್.', 'sizes.cta': 'ನನ್ನ ಸೈಜ್‌ಗಳು ತೆರೆಯಿರಿ',
    'report.title': 'ಇಂಡಿಯಾ ಸೈಜ್ ರಿಪೋರ್ಟ್', 'report.line': 'ಎಣಿಕೆಗೆ ಒಪ್ಪಿದವರಿಂದ, ಭಾರತೀಯ ದೇಹಗಳು ಸೈಜ್‌ಗಳಲ್ಲಿ ಹೇಗೆ ಹಂಚಿಕೆಯಾಗಿವೆ.', 'report.cta': 'ವರದಿ ನೋಡಿ',
    'measure.title': 'ನನ್ನ ಅಳತೆಗಳು', 'measure.line': 'ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ನೋಡಿ, ಸರಿಪಡಿಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.', 'measure.cta': 'ಅಳತೆಗಳನ್ನು ನೋಡಿ',
    'settings.title': 'ಖಾತೆ & ಗೌಪ್ಯತೆ', 'settings.line': 'ನಿಮ್ಮ ಹೆಸರು, ಭಾಷೆ, ಸೆಷನ್‌ಗಳು, ಮತ್ತು ಎಲ್ಲವನ್ನೂ ಅಳಿಸುವುದು.', 'settings.cta': 'ಸೆಟ್ಟಿಂಗ್‌ಗಳನ್ನು ತೆರೆಯಿರಿ',
    'brand.title': 'ಬ್ರ್ಯಾಂಡ್ ಹಬ್', 'brand.line': 'ಅಂಗಡಿಗಳು ಮತ್ತು ಬ್ರ್ಯಾಂಡ್‌ಗಳಿಗಾಗಿ: ಉತ್ಪನ್ನಗಳು, QR ಟ್ರಯಲ್ ಟ್ಯಾಗ್‌ಗಳು, ಫಿಟ್ ವೆರಿಫೈಡ್ ಮತ್ತು ಒಳನೋಟಗಳು.', 'brand.cta': 'ಬ್ರ್ಯಾಂಡ್ ಹಬ್ ತೆರೆಯಿರಿ',
    'maker.title': 'ಮೇಕರ್ ನೆಟ್‌ವರ್ಕ್', 'maker.line': 'ಬ್ರ್ಯಾಂಡ್‌ಗಳಿಗಾಗಿ: ವಿನ್ಯಾಸಕಾರರ ಒಪ್ಪಿಗೆ ಮತ್ತು ಕ್ರೆಡಿಟ್‌ನೊಂದಿಗೆ, ಹೆಚ್ಚು ಮತ ಪಡೆದ ಟ್ರೆಂಡ್ ಬೋರ್ಡ್ ಡಿಸೈನ್‌ಗಳನ್ನು ತಯಾರಿಸಿ.', 'maker.cta': 'ಮೇಕರ್ ನೆಟ್‌ವರ್ಕ್ ತೆರೆಯಿರಿ',
    english: '(ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ)',
  },
  ml: {
    morning: 'സുപ്രഭാതം', afternoon: 'നമസ്കാരം', evening: 'ശുഭ സായാഹ്നം', ring: 'പ്രൊഫൈൽ {n}% പൂർത്തിയായി', welcome: 'FitVerse-ലേക്ക് സ്വാഗതം, {name}',
    kicker: 'നിങ്ങളുടെ ഫിറ്റ് സ്റ്റുഡിയോ', hasProfile: 'നിങ്ങളുടെ അളവുകൾ സേവ് ചെയ്തു. വസ്ത്രങ്ങൾ ട്രൈ ചെയ്യൂ, അല്ലെങ്കിൽ അളവുകൾ പരിശോധിക്കൂ.',
    noProfile: 'ബോഡി സ്കാനിൽ തുടങ്ങൂ: രണ്ട് ഫോട്ടോകളും ഉയരവും, ഏകദേശം ഒരു മിനിറ്റ്.', step1: 'അക്കൗണ്ടും സ്വകാര്യതാ ഉറപ്പും', step2: 'ശരീര അളവുകൾ',
    step3: 'ആദ്യ ഫിറ്റ് ചെക്ക്', myVerified: 'എന്റെ ഫിറ്റ് വെരിഫൈഡ്', sizeOf: '{product} · സൈസ് {size}', freeUntil: '{date} വരെ സൗജന്യ മാറ്റം', used: 'ഉപയോഗിച്ചു', expired: 'കാലാവധി കഴിഞ്ഞു',
    'scan.title': 'ബോഡി സ്കാൻ', 'scan.line': 'രണ്ട് ഫോട്ടോകളും ഉയരവും നൽകിയാൽ അളവുകൾ കിട്ടും.', 'scan.cta': 'ബോഡി സ്കാൻ തുടങ്ങുക',
    'trial.title': 'ലൈവ് ട്രയൽ റൂം', 'trial.line': 'ഒരു വസ്ത്രത്തിന്റെ ഫോട്ടോ അപ്‌ലോഡ് ചെയ്ത്, ക്യാമറയിൽ ലൈവായി നിങ്ങളുടെ മേൽ കാണൂ.', 'trial.cta': 'ട്രയൽ റൂം തുറക്കുക',
    'acc.title': 'ആക്സസറി ട്രൈ-ഓൺ', 'acc.line': 'കണ്ണട, ജിമിക്കി, മാല, വാച്ച്, മോതിരം, ക്യാമറയിൽ ലൈവായി. കണ്ണടയ്ക്ക് ഫ്രെയിം ഫിറ്റ്.', 'acc.cta': 'ആക്സസറികൾ ട്രൈ ചെയ്യുക',
    'colours.title': 'നിങ്ങൾക്കിണങ്ങുന്ന നിറങ്ങൾ', 'colours.line': 'ഒരു സെൽഫിയും മൂന്ന് ചോദ്യങ്ങളും: നിങ്ങളുടെ ചർമ്മനിറം, അണ്ടർടോൺ, മുഖാകൃതി, നിങ്ങൾക്കിണങ്ങുന്ന നിറങ്ങൾ, ലിപ്സ്റ്റിക്കുകൾ, ഫ്രെയിമുകൾ.', 'colours.cta': 'എന്റെ നിറങ്ങൾ കണ്ടെത്തുക',
    'look.title': 'സമ്പൂർണ്ണ ലുക്ക്', 'look.line': 'മുടിയുടെ നിറവും മേക്കപ്പും, ട്രയൽ റൂമിൽ ലൈവായി, നിങ്ങളുടെ വസ്ത്രത്തിനും അവസരത്തിനും ഇണങ്ങുംവിധം. ലുക്കുകൾ സേവ് ചെയ്യൂ, താരതമ്യം ചെയ്യൂ, പങ്കിടൂ.', 'look.cta': 'ഒരു ലുക്ക് പ്ലാൻ ചെയ്യുക',
    'design.title': 'ഡിസൈൻ സ്റ്റുഡിയോ', 'design.line': 'കുർത്ത, ബ്ലൗസ്, ഷർട്ട് അല്ലെങ്കിൽ ഡ്രസ് ഡിസൈൻ ചെയ്ത്, 3D-യിലും നിങ്ങളുടെ മേലും കാണൂ, തയ്യൽക്കാരന് തയ്ക്കാനുള്ള സ്പെക്ക് ഷീറ്റ് പ്രിന്റ് ചെയ്യൂ.', 'design.cta': 'ഡിസൈൻ തുടങ്ങുക',
    'trends.title': 'ട്രെൻഡ് ബോർഡ്', 'trends.line': 'ഇഷ്ടമുള്ള ഡിസൈനുകൾക്ക് വോട്ട് ചെയ്യൂ, അവ മാറ്റിയെടുക്കൂ, എന്താണ് ഉയരുന്നതെന്ന് കാണൂ.', 'trends.cta': 'ട്രെൻഡ് ബോർഡ് തുറക്കുക',
    'tailor.title': 'ടെയ്‌ലർ കണക്ട്', 'tailor.line': 'ആൾട്ടറേഷനോ നിങ്ങളുടെ ഡിസൈൻ തയ്ക്കാനോ, കൃത്യമായ അളവുകളോടെ, അടുത്തുള്ള തയ്യൽക്കാരനെ കണ്ടെത്തൂ.', 'tailor.cta': 'തയ്യൽക്കാരനെ കണ്ടെത്തുക',
    'orders.title': 'എന്റെ ഓർഡറുകൾ', 'orders.line': 'നിങ്ങളുടെ ആൾട്ടറേഷനും തയ്യലും: പുരോഗതി, തയ്യൽക്കാരനുമായുള്ള സന്ദേശങ്ങൾ, റേറ്റിംഗുകൾ.', 'orders.cta': 'ഓർഡറുകൾ കാണുക',
    'shop.title': 'ക്രിയേറ്റർ ഷോപ്പ്', 'shop.line': 'മറ്റ് ഡിസൈനർമാരുടെ ഡിസൈനുകൾ വാങ്ങൂ, അല്ലെങ്കിൽ നിങ്ങൾ പ്രസിദ്ധീകരിച്ച ഡിസൈനുകൾ വിൽക്കൂ.', 'shop.cta': 'ഷോപ്പ് തുറക്കുക',
    'requests.title': 'അഭ്യർത്ഥനകൾ', 'requests.line': 'നിങ്ങളുടെ ഡിസൈനുകൾ നിർമ്മിക്കാൻ ചോദിക്കുന്ന ബ്രാൻഡുകൾ, നിങ്ങളുടെ ഡിസൈനുകൾ വാങ്ങുന്നവർ, നിങ്ങൾ വാങ്ങാൻ ചോദിച്ചവ.', 'requests.cta': 'അഭ്യർത്ഥനകൾ കാണുക',
    'bulk.title': 'ബൾക്ക് ഫിറ്റിംഗ്', 'bulk.line': 'സ്കൂളുകൾ, ആശുപത്രികൾ, കമ്പനികൾ: ഒരു ലിങ്കിലൂടെ എല്ലാവരുടെയും സൈസ് എടുത്ത് ആകെ എണ്ണം നേടൂ.', 'bulk.cta': 'ഫിറ്റിംഗ് തുടങ്ങുക',
    'desk.title': 'ടെയ്‌ലർ ഡെസ്ക്', 'desk.line': 'നിങ്ങൾ തയ്യൽക്കാരനാണോ? നിങ്ങളുടെ കട FitVerse-ൽ ചേർത്ത്, കൃത്യമായ അളവുകളോടെ ഓർഡറുകൾ സ്വീകരിക്കൂ.', 'desk.cta': 'ടെയ്‌ലർ ഡെസ്ക് തുറക്കുക',
    'wardrobe.title': 'എന്റെ വാർഡ്രോബ്', 'wardrobe.line': 'നിങ്ങളുടെ വസ്ത്രങ്ങളുടെ ഫോട്ടോ എടുക്കൂ; അവ മുറിച്ചെടുത്ത് ടാഗ് ചെയ്യും, നിങ്ങൾക്കായി വസ്ത്രക്കൂട്ടുകൾ പ്ലാൻ ചെയ്യും.', 'wardrobe.cta': 'വാർഡ്രോബ് തുറക്കുക',
    'occasions.title': 'അവസര പ്ലാനർ', 'occasions.line': 'കല്യാണം, ഓഫീസ്, അമ്പലം, യാത്രകൾ: ഇണങ്ങുന്ന വസ്ത്രങ്ങളും പാക്കിംഗ് ലിസ്റ്റും.', 'occasions.cta': 'ഒരു അവസരം പ്ലാൻ ചെയ്യുക',
    'family.title': 'ഫാമിലി ബോർഡ്', 'family.line': 'ഒരുമിച്ച് ചേരുന്ന വസ്ത്രങ്ങൾ പ്ലാൻ ചെയ്ത്, WhatsApp-ൽ നിന്ന് വോട്ട് ചെയ്യൂ.', 'family.cta': 'ഫാമിലി ബോർഡ് തുറക്കുക',
    'fitid.title': 'എന്റെ ഫിറ്റ് ഐഡി', 'fitid.line': 'നിങ്ങളുടെ സൈസ് കാണിക്കുന്ന കടകൾ, അവയ്ക്ക് എന്ത് കാണാം, ആര് നോക്കി. എപ്പോൾ വേണമെങ്കിലും ആക്‌സസ് തിരിച്ചെടുക്കൂ.', 'fitid.cta': 'ഫിറ്റ് ഐഡി തുറക്കുക',
    'sizes.title': 'എന്റെ സൈസുകൾ', 'sizes.line': 'മറ്റ് ബ്രാൻഡുകളിൽ നിങ്ങൾ ധരിക്കുന്ന സൈസുകളും സൈസ് ട്രാൻസ്‌ലേറ്ററും: നിങ്ങൾ പരീക്ഷിക്കാത്ത ബ്രാൻഡിലെ സൈസ്.', 'sizes.cta': 'എന്റെ സൈസുകൾ തുറക്കുക',
    'report.title': 'ഇന്ത്യ സൈസ് റിപ്പോർട്ട്', 'report.line': 'എണ്ണപ്പെടാൻ സമ്മതിച്ചവരിൽ നിന്ന്, ഇന്ത്യൻ ശരീരങ്ങൾ സൈസുകളിൽ എങ്ങനെ വിതരണം ചെയ്യപ്പെട്ടിരിക്കുന്നു.', 'report.cta': 'റിപ്പോർട്ട് കാണുക',
    'measure.title': 'എന്റെ അളവുകൾ', 'measure.line': 'നിങ്ങളുടെ അളവുകൾ കാണൂ, തിരുത്തൂ അല്ലെങ്കിൽ ടൈപ്പ് ചെയ്യൂ.', 'measure.cta': 'അളവുകൾ കാണുക',
    'settings.title': 'അക്കൗണ്ട് & സ്വകാര്യത', 'settings.line': 'നിങ്ങളുടെ പേര്, ഭാഷ, സെഷനുകൾ, എല്ലാം നീക്കം ചെയ്യൽ.', 'settings.cta': 'ക്രമീകരണങ്ങൾ തുറക്കുക',
    'brand.title': 'ബ്രാൻഡ് ഹബ്', 'brand.line': 'കടകൾക്കും ബ്രാൻഡുകൾക്കും: ഉൽപ്പന്നങ്ങൾ, QR ട്രയൽ ടാഗുകൾ, ഫിറ്റ് വെരിഫൈഡ്, വിശകലനങ്ങൾ.', 'brand.cta': 'ബ്രാൻഡ് ഹബ് തുറക്കുക',
    'maker.title': 'മേക്കർ നെറ്റ്‌വർക്ക്', 'maker.line': 'ബ്രാൻഡുകൾക്ക്: ഡിസൈനറുടെ സമ്മതത്തോടെയും ക്രെഡിറ്റോടെയും, ഏറ്റവും കൂടുതൽ വോട്ട് കിട്ടിയ ട്രെൻഡ് ബോർഡ് ഡിസൈനുകൾ നിർമ്മിക്കൂ.', 'maker.cta': 'മേക്കർ നെറ്റ്‌വർക്ക് തുറക്കുക',
    english: '(ഇംഗ്ലീഷിൽ)',
  },
})

type Key = keyof typeof W.en

function greeting(t: (k: Key) => string) {
  const h = new Date().getHours()
  return t(h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening')
}

function ProgressRing({ value, label }: { value: number; label: string }) {
  const r = 52
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 120 120" className="size-32 -rotate-90" role="img" aria-label={label}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="rgb(245 239 230 / .12)" strokeWidth="10" />
      <motion.circle cx="60" cy="60" r={r} fill="none" stroke="#F0A830" strokeWidth="10" strokeLinecap="round" strokeDasharray={c}
        initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value) }} transition={{ duration: 1.4, delay: 0.4, ease: [0.22, 1, 0.36, 1] }} />
    </svg>
  )
}

// brand: these open Brand Hub pages, which are in English for now
const ACTIONS = [
  { k: 'scan', to: '/studio/scan', icon: Camera, tone: 'bg-marigold text-ink' },
  { k: 'trial', to: '/trial-room', icon: Shirt, tone: 'bg-ink text-ivory' },
  { k: 'acc', to: '/trial-room?tab=accessories', icon: Gem, tone: 'bg-ink-2 text-marigold' },
  { k: 'colours', to: '/studio/style', icon: Palette, tone: 'bg-kumkum text-ivory' },
  { k: 'look', to: '/studio/looks', icon: Wand2, tone: 'bg-ink text-marigold' },
  { k: 'design', to: '/studio/designs', icon: PenTool, tone: 'bg-marigold text-ink' },
  { k: 'trends', to: '/trends', icon: Flame, tone: 'bg-ink-2 text-ivory' },
  { k: 'tailor', to: '/tailors', icon: Scissors, tone: 'bg-kumkum text-ivory' },
  { k: 'orders', to: '/studio/orders', icon: ClipboardList, tone: 'bg-ivory text-ink' },
  { k: 'shop', to: '/shop', icon: ShoppingBag, tone: 'bg-marigold/40 text-ink' },
  { k: 'requests', to: '/studio/requests', icon: Inbox, tone: 'bg-ink text-ivory' },
  { k: 'bulk', to: '/studio/bulk', icon: Users, tone: 'bg-peacock text-ivory' },
  { k: 'desk', to: '/studio/tailor', icon: Scissors, tone: 'bg-sand text-ink' },
  { k: 'wardrobe', to: '/studio/wardrobe', icon: WandSparkles, tone: 'bg-peacock text-ivory' },
  { k: 'occasions', to: '/studio/occasions', icon: CalendarHeart, tone: 'bg-sand text-ink' },
  { k: 'family', to: '/studio/boards', icon: Users, tone: 'bg-marigold/40 text-ink' },
  { k: 'fitid', to: '/studio/fit-id', icon: Fingerprint, tone: 'bg-[linear-gradient(135deg,#1c1612,#7a4a14)] text-ivory' },
  { k: 'sizes', to: '/studio/sizes', icon: Languages, tone: 'bg-peacock-soft text-ink' },
  { k: 'report', to: '/size-report', icon: BarChart3, tone: 'bg-marigold/30 text-ink' },
  { k: 'measure', to: '/studio/measurements', icon: Ruler, tone: 'bg-peacock-soft text-ink' },
  { k: 'settings', to: '/studio/settings', icon: Settings2, tone: 'bg-ivory text-ink' },
  { k: 'brand', to: '/brand', icon: Store, tone: 'bg-kumkum text-ivory', english: true },
  { k: 'maker', to: '/brand/maker', icon: Factory, tone: 'bg-ink-2 text-marigold', english: true },
] as const

const dateIn = (iso: string, lang: Lang) => new Date(iso).toLocaleDateString(`${lang}-IN`)

export default function Studio() {
  const { data: me } = useMe()
  const m = useQuery({ queryKey: ['measurements'], queryFn: api.measurements })
  const verifs = useQuery({ queryKey: ['my-verifications'], queryFn: store.myVerifications })
  const [params, setParams] = useSearchParams()
  const toast = useToast()
  const welcomed = useRef(false)
  const t = useT(W)
  const c = useCommon()

  useEffect(() => {
    if (params.get('welcome') && !welcomed.current) {
      welcomed.current = true
      toast(t('welcome', { name: firstName(me) }))
      setParams({}, { replace: true })
    }
  }, [params, setParams, toast, me, t])

  const profile = m.data?.profile
  const progress = profile ? 0.66 : 0.33

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap">
        <div className="hero-glow relative overflow-hidden rounded-[32px] p-8 text-ivory md:p-12">
          <div className="grid items-center gap-8 lg:grid-cols-[1.3fr_1fr]">
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-ivory/50">{t('kicker')}</p>
              <h1 className={cn('mt-3 leading-[1.02]', t.lang === 'en' ? 'text-[clamp(2.4rem,5vw,4.2rem)]' : 'text-[clamp(2rem,4.2vw,3.4rem)]')} data-testid="greeting">
                {greeting(t)}, <em className="italic text-marigold">{firstName(me)}</em>.
              </h1>
              <p className="mt-4 max-w-lg text-lg text-ivory/70">{profile ? t('hasProfile') : t('noProfile')}</p>
            </div>
            <div className="flex items-center gap-6">
              <ProgressRing value={progress} label={t('ring', { n: Math.round(progress * 100) })} />
              <ul className="grid gap-2 text-[15px]">
                <li className="flex items-center gap-2"><span className="grid size-5 place-items-center rounded-full bg-ideal text-[11px] font-bold">✓</span> {t('step1')}</li>
                <li className={cn('flex items-center gap-2', !profile && 'text-ivory/55')}>
                  {profile ? <span className="grid size-5 place-items-center rounded-full bg-ideal text-[11px] font-bold">✓</span> : <span className="size-5 rounded-full border-2 border-ivory/25" />} {t('step2')}
                </li>
                <li className="flex items-center gap-2 text-ivory/55"><span className="size-5 rounded-full border-2 border-ivory/25" /> {t('step3')}</li>
              </ul>
            </div>
          </div>
          {profile && (
            <dl className="mt-8 flex flex-wrap gap-3" data-testid="summary">
              {(['chest', 'waist', 'hip', 'shoulder'] as const).filter((k) => profile.values[k]).map((k) => (
                <div key={k} className="rounded-2xl bg-ivory/8 px-4 py-2.5">
                  <dt className="text-xs font-bold uppercase tracking-wider text-ivory/50">{zoneName(c, k)}</dt>
                  <dd className="font-display text-2xl tabular-nums">{profile.values[k]} <span className="text-sm text-ivory/50">{c('cm')}</span></dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {ACTIONS.map((a, i) => (
            <motion.div key={a.to} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + i * 0.06 }}>
              <TiltCard className={cn('flex h-full flex-col p-7', a.tone)}>
                <a.icon className="size-7" aria-hidden />
                <h2 className={cn('mt-4 leading-tight', t.lang === 'en' ? 'text-[28px]' : 'text-2xl')}>{t(`${a.k}.title`)}</h2>
                <p className="mt-2 flex-1 opacity-75">{t(`${a.k}.line`)}</p>
                <Link to={a.to} className="mt-6 inline-flex min-h-12 items-center justify-center self-start rounded-full bg-current/0 px-5 font-bold ring-2 ring-current transition-transform hover:-translate-y-0.5 active:scale-95">
                  {t(`${a.k}.cta`)}
                </Link>
                {'english' in a && t('english') && <span className="mt-2 text-xs opacity-60">{t('english')}</span>}
              </TiltCard>
            </motion.div>
          ))}
        </div>

        {(verifs.data?.verifications.length ?? 0) > 0 && (
          <>
            <h2 className="mt-16 flex items-center gap-3 text-4xl"><BadgeCheck className="size-8 text-ideal" aria-hidden /> {t('myVerified')}</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {verifs.data!.verifications.map((v) => (
                <div key={v.code} className="rounded-[24px] bg-ink p-5 text-ivory">
                  <p className="text-sm text-ivory/60">{v.brand.name}</p>
                  <p className="font-bold">{t('sizeOf', { product: v.product.name, size: v.size })}</p>
                  <p className="mt-2 font-mono text-lg text-marigold">{v.code}</p>
                  <p className="text-xs text-ivory/60">{v.valid ? t('freeUntil', { date: dateIn(v.exchangeUntil, t.lang) }) : v.status === 'redeemed' ? t('used') : t('expired')}</p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  )
}
