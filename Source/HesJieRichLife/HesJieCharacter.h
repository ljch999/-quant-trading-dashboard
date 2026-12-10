#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "HesJieCharacter.generated.h"

UCLASS()
class HESJIERICHLIFE_API AHesJieCharacter : public ACharacter
{
    GENERATED_BODY()

public:
    AHesJieCharacter();

protected:
    virtual void SetupPlayerInputComponent(class UInputComponent* PlayerInputComponent) override;

private:
    void MoveForward(float Value);
    void MoveRight(float Value);
};