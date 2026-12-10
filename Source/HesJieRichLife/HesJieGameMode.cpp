#include "HesJieGameMode.h"
#include "HesJieCharacter.h"

AHesJieGameMode::AHesJieGameMode()
{
    DefaultPawnClass = AHesJieCharacter::StaticClass();
}