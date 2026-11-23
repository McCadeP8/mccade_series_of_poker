/**
 * Countries and names for generated players. Country shares loosely follow a
 * big live series field: mostly American, then Canada, Britain, Brazil and
 * Europe. Names match the country; most players are men, as in live poker.
 */

export interface CountryNames {
  readonly country: string;
  /** Share of the field, before normalising. */
  readonly weight: number;
  readonly men: readonly string[];
  readonly women: readonly string[];
  readonly last: readonly string[];
}

const words = (text: string) => text.trim().split(/\s+/);

/** Share of players who are women. */
export const WOMEN_SHARE = 0.06;

export const COUNTRIES: readonly CountryNames[] = [
  {
    country: "United States",
    weight: 62,
    men: words(`
      James John Robert Michael William David Richard Joseph Thomas Charles Christopher Daniel Matthew Anthony Mark
      Donald Steven Paul Andrew Joshua Kenneth Kevin Brian George Timothy Ronald Edward Jason Jeffrey Ryan Jacob Gary
      Nicholas Eric Jonathan Stephen Larry Justin Scott Brandon Benjamin Samuel Gregory Alexander Frank Patrick Raymond
      Jack Dennis Jerry Tyler Aaron Jose Adam Nathan Henry Douglas Zachary Peter Kyle Ethan Walter Noah Jeremy Christian
      Keith Roger Terry Gerald Harold Sean Austin Carl Arthur Lawrence Dylan Jesse Jordan Bryan Billy Joe Bruce Gabriel
      Logan Albert Willie Alan Juan Wayne Elijah Randy Roy Vincent Ralph Eugene Russell Bobby Mason Philip Louis Chad
      Travis Derek Shane Cody Brett Luke Cole Dustin Trevor Garrett Mitchell Spencer Colin Blake Seth Grant Wesley Corey
      Marcus Darren Phil Mike Dan Chris Jim Tom Ben Matt Nick Joey Danny Tony Rick Steve Dave Greg Jeff Doug Ted Ray
      Victor Carlos Luis Miguel Antonio Ricardo Manuel Hector Javier Andre Darnell Terrence Jamal Malik Andre Curtis
      Leon Melvin Calvin Lamar Reggie Maurice Jerome Kenny Owen Caleb Hunter Connor Evan Ian Max Sam Alex Vince Allen
      Brad Craig Todd Troy Lance Clint Kurt Jared Neil Barry Glenn Lee Stuart Howard Stanley Marvin Leonard Norman Herb
      Isaac Levi Eli Gavin Chase Parker Bryce Tanner Riley Hayden Jake Drew Zach Kai Ty Wade Brent Rex Duke Hank Clay
    `),
    women: words(`
      Mary Jennifer Linda Patricia Elizabeth Susan Jessica Sarah Karen Lisa Nancy Betty Sandra Ashley Kimberly Emily
      Donna Michelle Carol Amanda Melissa Deborah Stephanie Rebecca Laura Sharon Cynthia Kathy Amy Angela Vanessa Kelly
      Maria Jamie Erin Heather Nicole Rachel Megan Danielle Jenna Kristen Allison Lauren Brooke Tiffany Monica Tracy
    `),
    last: words(`
      Smith Johnson Williams Brown Jones Garcia Miller Davis Rodriguez Martinez Hernandez Lopez Gonzalez Wilson Anderson
      Thomas Taylor Moore Jackson Martin Lee Perez Thompson White Harris Sanchez Clark Ramirez Lewis Robinson Walker
      Young Allen King Wright Scott Torres Nguyen Hill Flores Green Adams Nelson Baker Hall Rivera Campbell Mitchell
      Carter Roberts Gomez Phillips Evans Turner Diaz Parker Cruz Edwards Collins Reyes Stewart Morris Morales Murphy
      Cook Rogers Gutierrez Ortiz Morgan Cooper Peterson Bailey Reed Kelly Howard Ramos Kim Cox Ward Richardson Watson
      Brooks Chavez Wood James Bennett Gray Mendoza Ruiz Hughes Price Alvarez Castillo Sanders Patel Myers Long Ross
      Foster Jimenez Powell Jenkins Perry Russell Sullivan Bell Coleman Butler Henderson Barnes Gonzales Fisher
      Vasquez Simmons Romero Jordan Patterson Alexander Hamilton Graham Reynolds Griffin Wallace Moreno West Cole
      Hayes Bryant Herrera Gibson Ellis Tran Medina Aguilar Stevens Murray Ford Castro Marshall Owens Harrison
      Fernandez McDonald Woods Washington Kennedy Wells Vargas Henry Chen Freeman Webb Tucker Guzman Burns Crawford
      Olson Simpson Porter Hunter Gordon Mendez Silva Shaw Snyder Mason Dixon Munoz Hunt Hicks Holmes Palmer Wagner
      Black Robertson Boyd Rose Stone Salazar Fox Warren Mills Meyer Rice Schmidt Garza Daniels Ferguson Nichols
      Stephens Soto Weaver Ryan Gardner Payne Grant Dunn Kelley Spencer Hawkins Arnold Pierce Vazquez Hansen Peters
      Santos Hart Bradley Knight Elliott Cunningham Duncan Armstrong Hudson Carroll Lane Riley Andrews Alvarado Ray
      Delgado Berry Perkins Hoffman Johnston Matthews Pena Richards Contreras Willis Carpenter Lawrence Sandoval
      Guerrero George Chapman Rios Estrada Ortega Watkins Greene Nunez Wheeler Valdez Harper Burke Larson Santiago
      Maldonado Morrison Franklin Carlson Austin Dominguez Carr Lawson Jacobs OBrien Lynch Singh Vega Bishop Montgomery
      Oliver Jensen Harvey Williamson Gilbert Dean Sims Espinoza Howell Li Wong Reid Hanson Le McCoy Garrett Burton
      Fuller Wang Weber Welch Rojas Lucas Marquez Fields Park Yang Little Banks Padilla Day Walsh Bowman Schultz Luna
      Fowler Mejia Davidson Acosta Brewer May Holland Juarez Newman Pearson Curtis Cortez Douglas Schneider Joseph
      Barrett Navarro Figueroa Keller Avila Wade Molina Stanley Hopkins Campos Barnett Bates Chambers Caldwell Beck
      Lambert Miranda Byrd Craig Ayala Lowe Frazier Powers Neal Leonard Gregory Carrillo Sutton Fleming Rhodes Shelton
      Schwartz Norris Jennings Watts Duran Walters Cohen McDaniel Moran Parks Steele Vaughn Becker Holt DeLeon Barker
      Terry Hale Leon Hail Benson Haynes Horton Miles Lyons Pham Graves Bush Thornton Wolfe Warner Cabrera McKinney
      Mann Zimmerman Dawson Lara Fletcher Page McCarthy Love Robles Cervantes Solis Erickson Reeves Chang Klein
      Salinas Fuentes Baldwin Daniel Simon Velasquez Hardy Higgins Aguirre Lin Cummings Chandler Sharp Barber Bowen
      Ochoa Dennis Robbins Liu Ramsey Francis Griffith Paul Blair OConnor Cardenas Pacheco Cross Calderon Quinn Moss
      Swanson Chan Rivas Khan Rodgers Serrano Fitzgerald Rosales Stevenson Christensen Manning Gill Curry McLaughlin
      Harmon McGee Gross Doyle Garner Newton Burgess Reese Walton Blake Trujillo Adkins Brady Goodman Roman Webster
      Goodwin Fischer Huang Potter Delacruz Montoya Todd Wu Hines Mullins Castaneda Malone Cannon Tate Mack Sherman
      Hubbard Hodges Zhang Guerra Wolf Valencia Saunders Franco Rowe Gallagher Farmer Hammond Hampton Townsend
      Ingram Wise Gallegos Clarke Barton Schroeder Maxwell Waters Logan Camacho Strickland Norman Person Colon
      Parsons Frank Harrington Glover Osborne Buchanan Casey Floyd Patton Ibarra Ball Tyler Suarez Bowers Orozco
      Salas Cobb Gibbs Andrade Bauer Conner Moody Escobar McGuire Lloyd Mueller Hartman French Kramer McBride Pope
      Lindsey Velazquez Norton McCormick Sparks Flynn Yates Hogan Marsh Macias Villanueva Zamora Pratt Stokes Owen
      Ballard Lang Brock Villarreal Charles Drake Barrera Cain Patrick Pineda Burnett Mercado Santana Shepherd Bautista
      Ali Shaffer Lamb Trevino McKenzie Hess Beil Olsen Cochran Morton Nash Wilkins Petersen Briggs Shah Roth Nicholson
      Holloway Lozano Rangel Flowers Hoover Short Arias Mora Valenzuela Bryan Meyers Weiss Underwood Bass Greer Summers
      Houston Carson Morrow Clayton Whitaker Decker Yoder Collier Zuniga Carey Wilcox Melendez Poole Roberson Larsen
      Conley Davenport Copeland Massey Lam Huff Rocha Cameron Jefferson Hood Monroe Anthony Pittman Huynh Randall
      Singleton Kirk Combs Mathis Christian Skinner Bradford Richard Galvan Wall Boone Kirby Wilkinson Bridges Bruce
      Atkinson Velez Meza Roy Vincent York Hodge Villa Abbott Allison Tapia Gates Chase Sosa Sweeney Farrell Wyatt
      Dalton Horn Barron Phelps Yu Dickerson Heath Foley Atkins Mathews Bonilla Acevedo Benitez Zavala Hensley Glenn
      Cisneros Harrell Shields Rubio Choi Huffman Boyer Garrison Arroyo Bond Kane Hancock Callahan Dillon Cline Wiggins
      Grimes Arellano Melton ONeill Savage Ho Beltran Pitts Parrish Ponce Rich Booth Koch Golden Ware Brennan McDowell
      Marks Cantu Humphrey Baxter Sawyer Clay Tanner Hutchinson Kaur Berg Wiley Gilmore Russo Villegas Hobbs Keith
      Wilkerson Ahmed Beard McClain Montes Mata Rosario Vang Walter Henson ONeal Mosley McClure Beasley Stephenson
      Snow Huerta Preston Vance Barry Johns Eaton Blackwell Dyer Prince Macdonald Solomon Guevara Stafford English
      Hurst Woodard Cortes Shannon Kemp Nolan McCullough Merritt Murillo Moon Salgado Strong Kline Cordova Barajas
      Roach Rosas Winters Jacobson Lester Knox Bullock Kerr Leach Meadows Davila Orr Whitehead Pruitt Kent Conway
      McKee Barr David Dejesus Marin Berger McIntyre Blankenship Gaines Palacios Cuevas Bartlett Durham Dorsey McCall
      ODonnell Stein Browning Stout Lowery Sloan McLean Hendricks Calhoun Sexton Chung Gentry Hull Duarte Ellison
      Nielsen Gillespie Buck Middleton Sellers Leblanc Esparza Hardin Bradshaw McIntosh Howe Livingston Frost Glass
      Morse Knapp Herman Stark Bravo Noble Spears Weeks Corona Frederick Buckley McFarland Hebert Enriquez Hickman
      Quintero Randolph Schaefer Walls Trejo House Reilly Pennington Michael Conrad Giles Benjamin Crosby Fitzpatrick
    `),
  },
  {
    country: "Canada",
    weight: 6,
    men: words(`Liam Noah Lucas William Benjamin Logan Nathan Jacob Ethan Alexandre Olivier Gabriel Felix Mathieu Etienne
      Antoine Samuel Marc Philippe Jean Luc Pierre Francois Guillaume Simon Tyler Connor Brett Wayne Ryan Mike Kevin Daniel
      Jason Scott Darren Kyle Evan Graham Mark Dave Chris Steve Andrew Patrick Sean Colin Derek Shawn Corey`),
    women: words(`Emma Olivia Charlotte Chloe Sophie Isabelle Marie Julie Megan Sarah Jessica Amelie Camille Kristen`),
    last: words(`Tremblay Gagnon Roy Cote Bouchard Gauthier Morin Lavoie Fortin Gagne Ouellet Pelletier Belanger Levesque
      Bergeron Leblanc Paquette Girard Simard Boucher Caron Beaulieu Cloutier Dube Poirier Fournier Lapointe Leclerc
      Lefebvre Poulin Thibault St-Pierre Nadeau Martel Gilbert Hebert Smith Brown Tremblay Martin Roy Wilson MacDonald
      Taylor Campbell Anderson Leblanc Thompson White Moore Murray Clarke Stewart Young Ross Fraser Mackenzie Grant
      Robertson Reid Scott Hughes Graham Morrison Kennedy Ferguson Johnston Bell McLean Henderson Hamilton Wong Chan
      Li Singh Patel Sidhu Gill Dhillon Grewal Sandhu Nguyen Kowalski Ivanov Romano Rossi Schneider Muller Nielsen Hansen`),
  },
  {
    country: "United Kingdom",
    weight: 5,
    men: words(`Oliver George Harry Jack Jacob Charlie Thomas Oscar William James Henry Leo Alfie Joshua Freddie Archie
      Ethan Isaac Alexander Joseph Edward Samuel Max Daniel Arthur Lucas Mohammed Liam Callum Jamie Connor Ryan Lewis
      Kieran Dean Lee Gareth Rhys Owen Dylan Craig Stuart Neil Ian Gavin Ross Barry Nigel Simon Toby Ollie Rob Andy`),
    women: words(`Olivia Amelia Isla Ava Emily Sophie Grace Lily Freya Charlotte Ellie Holly Lucy Hannah Chloe Jade`),
    last: words(`Smith Jones Williams Taylor Brown Davies Evans Wilson Thomas Johnson Roberts Robinson Thompson Wright
      Walker White Edwards Hughes Green Hall Lewis Harris Clarke Patel Jackson Wood Turner Martin Cooper Hill Ward
      Morris Moore Clark Lee King Baker Harrison Morgan Allen James Scott Phillips Watson Davis Parker Price Bennett
      Young Griffiths Mitchell Kelly Cook Carter Richardson Bailey Collins Bell Shaw Murphy Miller Cox Richards Khan
      Marshall Anderson Simpson Ellis Adams Singh Begum Wilkinson Foster Chapman Powell Webb Rogers Gray Mason Ali
      Hunt Hussain Campbell Matthews Owen Palmer Holmes Mills Barnes Knight Lloyd Butler Russell Barker Fisher Stevens
      Jenkins Murray Dixon Harvey Graham Pearson Ahmed Fletcher Walsh Kaur Gibson Howard Andrews Stewart Elliott Reynolds
      Saunders Payne Fox Ford Pearce Day Brooks West Lawrence Cole Atkinson Bradley Spencer Gill Dawson Ball Burton
      ONeill Watts Rose Booth Perry Ryan Grant Wells Armstrong Francis Rees Hayes Hart Hudson Newman Barrett Webster`),
  },
  {
    country: "Brazil",
    weight: 3,
    men: words(`Joao Pedro Lucas Gabriel Rafael Felipe Bruno Gustavo Thiago Mateus Leonardo Rodrigo Andre Diego Marcelo
      Fernando Ricardo Paulo Carlos Eduardo Vinicius Caio Daniel Leandro Renato Fabio Sergio Alexandre Murilo Henrique`),
    women: words(`Ana Maria Juliana Camila Fernanda Beatriz Larissa Mariana Leticia Gabriela`),
    last: words(`Silva Santos Oliveira Souza Rodrigues Ferreira Alves Pereira Lima Gomes Costa Ribeiro Martins Carvalho
      Almeida Lopes Soares Fernandes Vieira Barbosa Rocha Dias Nascimento Andrade Moreira Nunes Marques Machado Mendes
      Freitas Cardoso Ramos Goncalves Santana Teixeira Araujo Pinto Correia Moura Cavalcanti Monteiro Campos Azevedo`),
  },
  {
    country: "Germany",
    weight: 3,
    men: words(`Maximilian Alexander Paul Elias Felix Leon Lukas Jonas Tim Niklas Jan Tobias Philipp Moritz Florian
      Sebastian Stefan Markus Michael Andreas Thomas Christian Daniel Matthias Dominik Fabian Julian Kevin Dennis Sven`),
    women: words(`Anna Lena Laura Julia Lisa Sarah Hannah Katharina Johanna Sophie`),
    last: words(`Muller Schmidt Schneider Fischer Weber Meyer Wagner Becker Schulz Hoffmann Schafer Koch Bauer Richter
      Klein Wolf Schroder Neumann Schwarz Zimmermann Braun Kruger Hofmann Hartmann Lange Schmitt Werner Schmitz Krause
      Meier Lehmann Schmid Schulze Maier Kohler Herrmann Konig Walter Mayer Huber Kaiser Fuchs Peters Lang Scholz Vogel`),
  },
  {
    country: "France",
    weight: 2.5,
    men: words(`Lucas Hugo Louis Gabriel Arthur Jules Nathan Thomas Antoine Maxime Alexandre Nicolas Julien Romain
      Guillaume Pierre Vincent Mathieu Sebastien Olivier Benjamin Adrien Clement Bastien Florian Quentin Kevin Yann`),
    women: words(`Camille Manon Lea Chloe Sarah Ines Julie Marie Pauline Emma`),
    last: words(`Martin Bernard Dubois Thomas Robert Richard Petit Durand Leroy Moreau Simon Laurent Lefebvre Michel
      Garcia David Bertrand Roux Vincent Fournier Morel Girard Andre Lefevre Mercier Dupont Lambert Bonnet Francois
      Martinez Legrand Garnier Faure Rousseau Blanc Guerin Muller Henry Roussel Nicolas Perrin Morin Mathieu Clement`),
  },
  {
    country: "China",
    weight: 2,
    men: words(`Wei Jun Hao Lei Jie Tao Ming Qiang Yong Gang Bin Feng Chao Peng Hui Long Xin Yu Kai Bo Jian Dong Liang`),
    women: words(`Fang Li Na Jing Ying Xiu Mei Lan`),
    last: words(`Wang Li Zhang Liu Chen Yang Huang Zhao Wu Zhou Xu Sun Ma Zhu Hu Guo He Lin Gao Luo Zheng Liang Xie Song
      Tang Han Feng Deng Cao Peng Zeng Xiao Tian Dong Pan Yuan Cai Jiang Yu Du Ye Cheng Wei Su Lu Ding Ren Shen`),
  },
  {
    country: "Italy",
    weight: 1.5,
    men: words(`Francesco Alessandro Lorenzo Matteo Andrea Gabriele Leonardo Riccardo Davide Tommaso Giuseppe Marco
      Luca Simone Federico Stefano Paolo Antonio Dario Mario Roberto Massimo Giovanni Fabio`),
    women: words(`Giulia Sofia Martina Chiara Francesca Alessia Sara`),
    last: words(`Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Marino Greco Bruno Gallo Conti DeLuca
      Mancini Costa Giordano Rizzo Lombardi Moretti Barbieri Fontana Santoro Mariani Rinaldi Caruso Ferrara Galli
      Martini Leone Longo Gentile Martinelli Vitale Lombardo Serra Coppola DeSantis DAngelo Marchetti`),
  },
  {
    country: "Spain",
    weight: 1.5,
    men: words(`Hugo Martin Lucas Daniel Pablo Alejandro Adrian Alvaro David Mario Diego Javier Sergio Carlos Raul
      Ivan Jorge Miguel Ruben Victor Marcos Oscar Alberto Juan Manuel Fernando`),
    women: words(`Lucia Sofia Maria Paula Laura Marta Elena Carmen`),
    last: words(`Garcia Rodriguez Gonzalez Fernandez Lopez Martinez Sanchez Perez Gomez Martin Jimenez Ruiz Hernandez
      Diaz Moreno Munoz Alvarez Romero Alonso Gutierrez Navarro Torres Dominguez Vazquez Ramos Gil Ramirez Serrano
      Blanco Molina Morales Suarez Ortega Delgado Castro Ortiz Rubio Marin Sanz Nunez Iglesias Medina Garrido Cortes`),
  },
  {
    country: "Russia",
    weight: 1.5,
    men: words(`Alexander Dmitry Maxim Sergey Andrey Alexey Artem Ilya Kirill Mikhail Nikita Matvey Roman Egor Ivan
      Vladimir Anatoly Pavel Denis Yuri Oleg Igor Viktor Konstantin Stanislav`),
    women: words(`Anastasia Maria Daria Anna Elena Olga Natalia Ekaterina`),
    last: words(`Ivanov Smirnov Kuznetsov Popov Vasiliev Petrov Sokolov Mikhailov Novikov Fedorov Morozov Volkov
      Alekseev Lebedev Semenov Egorov Pavlov Kozlov Stepanov Nikolaev Orlov Andreev Makarov Nikitin Zakharov Zaitsev
      Soloviev Borisov Yakovlev Grigoriev Romanov Vorobiev Sergeev Kuzmin Frolov Alexandrov Dmitriev Korolev Gusev`),
  },
  {
    country: "Australia",
    weight: 1.5,
    men: words(`Jack Oliver William Noah Thomas James Lucas Ethan Lachlan Cooper Riley Mitchell Liam Joshua Benjamin
      Samuel Jayden Daniel Matthew Nathan Bradley Shane Darren Craig Glenn Brett Jarrod Aaron Luke`),
    women: words(`Charlotte Olivia Mia Ava Chloe Emily Isla Zoe Jessica Kate`),
    last: words(`Smith Jones Williams Brown Wilson Taylor Johnson White Martin Anderson Thompson Nguyen Thomas Walker
      Harris Lee Ryan Robinson Kelly King Davis Wright Evans Roberts Green Hall Wood Jackson Clarke Patel Khan Lewis
      James Phillips Mitchell Turner Hughes ONeill Murphy Campbell Bell Edwards Scott Cooper Morris Ward Watson Young`),
  },
  {
    country: "Mexico",
    weight: 1.5,
    men: words(`Santiago Mateo Sebastian Leonardo Matias Emiliano Diego Daniel Miguel Alejandro Jesus Jose Juan Luis
      Carlos Jorge Fernando Ricardo Eduardo Francisco Roberto Arturo Hector Raul Rafael Oscar`),
    women: words(`Sofia Valentina Regina Camila Maria Fernanda Ximena Daniela`),
    last: words(`Hernandez Garcia Martinez Lopez Gonzalez Perez Rodriguez Sanchez Ramirez Cruz Flores Gomez Morales
      Vazquez Reyes Jimenez Torres Diaz Gutierrez Ruiz Mendoza Aguilar Ortiz Moreno Castillo Romero Alvarez Mendez
      Chavez Rivera Juarez Ramos Dominguez Herrera Medina Castro Vargas Guzman Velazquez Rojas Contreras Salazar Luna`),
  },
  {
    country: "Netherlands",
    weight: 1,
    men: words(`Daan Sem Lucas Levi Finn Milan Jesse Bram Thijs Lars Ruben Stijn Tim Niels Jeroen Bas Joost Sander
      Martijn Pieter Wouter Koen Rick Dennis`),
    women: words(`Emma Julia Sophie Anna Lotte Fleur`),
    last: words(`DeJong Jansen DeVries VandenBerg VanDijk Bakker Janssen Visser Smit Meijer DeBoer Mulder DeGroot Bos
      Vos Peters Hendriks VanLeeuwen Dekker Brouwer DeWit Dijkstra Smits DeGraaf VanderMeer Kok Jacobs DeHaan Vermeulen`),
  },
  {
    country: "Sweden",
    weight: 1,
    men: words(`Lars Anders Johan Erik Per Karl Nils Magnus Mikael Fredrik Henrik Oskar Viktor Gustav Axel Emil
      Jonas Martin Simon Daniel Andreas Mattias Jesper Linus`),
    women: words(`Anna Maria Emma Elin Sara Linnea`),
    last: words(`Andersson Johansson Karlsson Nilsson Eriksson Larsson Olsson Persson Svensson Gustafsson Pettersson
      Jonsson Jansson Hansson Bengtsson Jonsson Lindberg Jakobsson Magnusson Lindstrom Olofsson Lindqvist Lindgren
      Berg Axelsson Bergstrom Lundberg Lind Lundgren Lundqvist Mattsson Berglund Fredriksson Sandberg Henriksson`),
  },
  {
    country: "Ireland",
    weight: 1,
    men: words(`Jack James Noah Conor Daniel Sean Cian Darragh Oisin Fionn Patrick Michael Liam Ciaran Eoin Niall
      Padraig Declan Shane Kevin Brian Ronan Aidan Colm`),
    women: words(`Aoife Saoirse Ciara Niamh Siobhan Grainne`),
    last: words(`Murphy Kelly OSullivan Walsh Smith OBrien Byrne Ryan OConnor ONeill OReilly Doyle McCarthy Gallagher
      ODoherty Kennedy Lynch Murray Quinn Moore McLoughlin OCarroll Connolly Daly OConnell Wilson Dunne Brennan Burke
      Collins Campbell Clarke Johnston Hughes Farrell Fitzgerald Brown Martin Maguire Nolan Flynn Thompson Callaghan`),
  },
  {
    country: "Israel",
    weight: 1,
    men: words(`David Yosef Ariel Noam Itai Eitan Omer Daniel Yonatan Amit Tal Lior Ido Gal Ron Yair Avi Moshe Eli Uri`),
    women: words(`Noa Tamar Maya Shira Yael`),
    last: words(`Cohen Levi Mizrahi Peretz Biton Dahan Avraham Friedman Agbaria Malka Azoulay Katz Yosef David Amar
      Ohayon Hadad Gabay BenDavid Shapiro Levy Klein Goldberg Rosen Ashkenazi Golan Sasson Navon Barak Shalom`),
  },
  {
    country: "Poland",
    weight: 1,
    men: words(`Jakub Kacper Szymon Jan Filip Antoni Mateusz Michal Bartosz Piotr Tomasz Pawel Krzysztof Marcin
      Lukasz Grzegorz Adam Dawid Wojciech Rafal Maciej Damian`),
    women: words(`Anna Zuzanna Julia Maja Katarzyna Agnieszka`),
    last: words(`Nowak Kowalski Wisniewski Wojcik Kowalczyk Kaminski Lewandowski Zielinski Szymanski Wozniak Dabrowski
      Kozlowski Jankowski Mazur Kwiatkowski Krawczyk Piotrowski Grabowski Nowakowski Pawlowski Michalski Nowicki
      Adamczyk Dudek Zajac Wieczorek Jablonski Krol Majewski Olszewski`),
  },
  {
    country: "Argentina",
    weight: 1,
    men: words(`Mateo Santiago Benjamin Thiago Joaquin Tomas Nicolas Martin Facundo Agustin Lucas Juan Pablo Ignacio
      Gonzalo Federico Leandro Matias Damian Ezequiel Sebastian Maximiliano`),
    women: words(`Martina Sofia Valentina Lucia Camila`),
    last: words(`Gonzalez Rodriguez Gomez Fernandez Lopez Diaz Martinez Perez Garcia Sanchez Romero Sosa Torres Alvarez
      Ruiz Ramirez Flores Benitez Acosta Medina Herrera Suarez Aguirre Gimenez Gutierrez Pereyra Rojas Molina Castro`),
  },
  {
    country: "Vietnam",
    weight: 1,
    men: words(`Minh Huy Khang Bao Phuc Anh Khoa Phat Dat Long Nam Quang Tuan Hung Duc Thanh Hai Son Trung Vinh`),
    women: words(`Linh Mai Lan Thao Ngoc`),
    last: words(`Nguyen Tran Le Pham Hoang Huynh Phan Vu Vo Dang Bui Do Ho Ngo Duong Ly`),
  },
  {
    country: "Japan",
    weight: 1,
    men: words(`Haruto Sota Yuto Hiroto Riku Yuki Kenta Takumi Daiki Shota Kazuki Ryo Takashi Hiroshi Satoshi Kenji
      Naoki Masato Kazuya Tomoya Yusuke Daisuke`),
    women: words(`Yui Hina Sakura Aoi Yuna`),
    last: words(`Sato Suzuki Takahashi Tanaka Watanabe Ito Yamamoto Nakamura Kobayashi Kato Yoshida Yamada Sasaki
      Yamaguchi Matsumoto Inoue Kimura Hayashi Shimizu Yamazaki Mori Abe Ikeda Hashimoto Yamashita Ishikawa Nakajima`),
  },
  {
    country: "South Korea",
    weight: 1,
    men: words(`Minjun Seojun Doyun Yejun Siwoo Hajun Jiho Junseo Jiwoo Hyunwoo Jaehyun Donghyun Sungmin Taeyang
      Youngho Jinwoo Sangwoo Kyungsoo`),
    women: words(`Seoyeon Jiwoo Haeun Minseo Jiyoung`),
    last: words(`Kim Lee Park Choi Jung Kang Cho Yoon Jang Lim Han Oh Seo Shin Kwon Hwang Ahn Song Jeon Hong`),
  },
  {
    country: "India",
    weight: 1,
    men: words(`Aarav Vivaan Aditya Vihaan Arjun Sai Reyansh Krishna Ishaan Rohan Rahul Amit Vikram Sanjay Raj Karan
      Nikhil Anil Suresh Arun Vijay Manish Deepak Akash`),
    women: words(`Aanya Diya Priya Ananya Pooja Kavya`),
    last: words(`Sharma Verma Gupta Singh Kumar Patel Shah Mehta Reddy Rao Nair Iyer Joshi Desai Kapoor Malhotra Chopra
      Bhatia Agarwal Banerjee Chatterjee Mukherjee Das Pillai Menon Jain Saxena Pandey Mishra Chauhan`),
  },
  {
    country: "Philippines",
    weight: 0.7,
    men: words(`Jose Juan Mark John Paolo Miguel Rafael Carlo Angelo Christian Jerome Joshua Kenneth Ramon Rodel Joel`),
    women: words(`Maria Angel Princess Kristine Joy`),
    last: words(`Santos Reyes Cruz Bautista Ocampo Garcia Mendoza Torres Tomas Andrada Castillo Flores Villanueva Ramos
      Castro Rivera Aquino Navarro Salazar Mercado DelaCruz Gonzales Lopez Aguilar Dizon`),
  },
  {
    country: "Austria",
    weight: 0.7,
    men: words(`Lukas Tobias Florian David Jakob Elias Felix Maximilian Simon Stefan Markus Christoph Thomas Michael Bernhard Manuel`),
    women: words(`Anna Lena Sarah Katharina Julia`),
    last: words(`Gruber Huber Bauer Wagner Muller Pichler Steiner Moser Mayer Hofer Leitner Berger Fuchs Eder Fischer
      Schmid Winkler Weber Schwarz Maier Schneider Reiter Mayr Schmidt Wimmer Egger Brunner Lang Baumgartner Auer`),
  },
  {
    country: "Belgium",
    weight: 0.7,
    men: words(`Lucas Louis Noah Arthur Adam Jules Victor Liam Thomas Nicolas Pieter Wouter Bart Kris Jeroen Maxime`),
    women: words(`Emma Olivia Louise Elise Marie`),
    last: words(`Peeters Janssens Maes Jacobs Mertens Willems Claes Goossens Wouters DeSmet Dubois Lambert Dupont
      Martin Simon Leroy Vermeulen VanDamme Hermans Michiels Desmet Lemmens Pauwels Aerts Claeys`),
  },
  {
    country: "Finland",
    weight: 0.6,
    men: words(`Juha Mikko Timo Matti Jari Antti Pekka Ville Janne Sami Jukka Petri Tuomas Lauri Eetu Joni Aleksi`),
    women: words(`Anna Laura Emilia Sanna Aino`),
    last: words(`Korhonen Virtanen Makinen Nieminen Makela Hamalainen Laine Heikkinen Koskinen Jarvinen Lehtonen
      Lehtinen Saarinen Salminen Heinonen Niemi Heikkila Kinnunen Salonen Turunen Salo Laitinen Tuominen Rantanen`),
  },
];

const totalWeight = COUNTRIES.reduce((sum, c) => sum + c.weight, 0);

/** Pick a country by its share of the field. `roll` is 0..1. */
export function countryFor(roll: number): CountryNames {
  let left = roll * totalWeight;
  for (const c of COUNTRIES) {
    left -= c.weight;
    if (left < 0) return c;
  }
  return COUNTRIES[COUNTRIES.length - 1]!;
}

/** Display form of a stored surname: "OBrien" -> "O'Brien", "DeJong" -> "de Jong" stays readable as "De Jong". */
export function displayLast(stored: string): string {
  if (/^O[A-Z]/.test(stored)) return `O'${stored.slice(1)}`;
  if (/^D[A-Z]/.test(stored) && stored.startsWith("DA")) return `D'${stored.slice(1)}`;
  const parts = stored.match(/^(De|Van|Vanden|Vander|Ben|Dela|Del|St-)(?=[A-Z])/);
  if (parts && stored.length > parts[0].length + 2) {
    const prefix = { Vanden: "Van den", Vander: "Van der", Dela: "Dela", "St-": "St-" }[parts[0]] ?? parts[0];
    const rest = stored.slice(parts[0].length);
    return prefix === "St-" ? `St-${rest}` : prefix === "Ben" ? `Ben-${rest}` : prefix === "Dela" ? `de la ${rest}` : `${prefix} ${rest}`;
  }
  return stored;
}

/** Two-letter country codes, for flags. */
const CODES: Record<string, string> = {
  "United States": "us", Canada: "ca", "United Kingdom": "gb", Brazil: "br", Germany: "de", France: "fr", China: "cn",
  Italy: "it", Spain: "es", Russia: "ru", Australia: "au", Mexico: "mx", Netherlands: "nl", Sweden: "se", Ireland: "ie",
  Israel: "il", Poland: "pl", Argentina: "ar", Vietnam: "vn", Japan: "jp", "South Korea": "kr", India: "in",
  Philippines: "ph", Austria: "at", Belgium: "be", Finland: "fi",
};

/** Countries to choose from, with their flag codes (flag-icons). */
export const NATIONALITIES: readonly { readonly name: string; readonly code: string }[] = [
  ["Argentina", "ar"], ["Australia", "au"], ["Austria", "at"], ["Belgium", "be"], ["Bolivia", "bo"], ["Brazil", "br"],
  ["Bulgaria", "bg"], ["Canada", "ca"], ["Chile", "cl"], ["China", "cn"], ["Colombia", "co"], ["Costa Rica", "cr"],
  ["Croatia", "hr"], ["Cyprus", "cy"], ["Czech Republic", "cz"], ["Denmark", "dk"], ["Dominican Republic", "do"],
  ["Ecuador", "ec"], ["Egypt", "eg"], ["Estonia", "ee"], ["Finland", "fi"], ["France", "fr"], ["Germany", "de"],
  ["Greece", "gr"], ["Hong Kong", "hk"], ["Hungary", "hu"], ["Iceland", "is"], ["India", "in"], ["Indonesia", "id"],
  ["Ireland", "ie"], ["Israel", "il"], ["Italy", "it"], ["Jamaica", "jm"], ["Japan", "jp"], ["Kazakhstan", "kz"],
  ["Latvia", "lv"], ["Lebanon", "lb"], ["Lithuania", "lt"], ["Luxembourg", "lu"], ["Malaysia", "my"], ["Malta", "mt"],
  ["Mexico", "mx"], ["Morocco", "ma"], ["Netherlands", "nl"], ["New Zealand", "nz"], ["Nigeria", "ng"], ["Norway", "no"],
  ["Pakistan", "pk"], ["Panama", "pa"], ["Peru", "pe"], ["Philippines", "ph"], ["Poland", "pl"], ["Portugal", "pt"],
  ["Puerto Rico", "pr"], ["Romania", "ro"], ["Russia", "ru"], ["Serbia", "rs"], ["Singapore", "sg"], ["Slovakia", "sk"],
  ["Slovenia", "si"], ["South Africa", "za"], ["South Korea", "kr"], ["Spain", "es"], ["Sweden", "se"],
  ["Switzerland", "ch"], ["Taiwan", "tw"], ["Thailand", "th"], ["Turkey", "tr"], ["Ukraine", "ua"],
  ["United Arab Emirates", "ae"], ["United Kingdom", "gb"], ["United States", "us"], ["Uruguay", "uy"],
  ["Venezuela", "ve"], ["Vietnam", "vn"],
].map(([name, code]) => ({ name: name!, code: code! }));

export function countryCode(country: string): string {
  return CODES[country] ?? NATIONALITIES.find((n) => n.name === country)?.code ?? "un";
}
